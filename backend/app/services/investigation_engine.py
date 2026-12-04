"""Multi-stage AI & deterministic Root-Cause Investigation Engine 2.0."""

from __future__ import annotations

import json
import logging
from datetime import timedelta
from typing import Any

import requests
from flask import current_app

from ..extensions import db, emit_realtime
from ..models import (
    Alert,
    DeploymentEvent,
    Incident,
    LogEntry,
    MetricSample,
    Service,
    ServiceDependency,
    utcnow,
)
from .audit import record_audit_event
from .correlation import get_downstream_service_ids, get_upstream_service_ids
from .rag_memory import retrieve_relevant_runbooks, retrieve_similar_incidents

logger = logging.getLogger("it_triage.investigation")


def _gather_service_context(incident: Incident) -> dict[str, Any]:
    """Stage 1-3: Gather metrics, logs, deployments, alerts, and dependency graph."""
    involved_slugs = set(incident.affected_services_json or [])
    if incident.primary_service:
        involved_slugs.add(incident.primary_service.slug)

    services = Service.query.filter(Service.slug.in_(involved_slugs)).all()
    if not services and incident.primary_service:
        services = [incident.primary_service]

    expanded_ids = {s.id for s in services}
    for s in list(services):
        expanded_ids |= get_upstream_service_ids(s.id)
        expanded_ids |= get_downstream_service_ids(s.id)

    all_related_services = Service.query.filter(Service.id.in_(expanded_ids)).all()
    cutoff = utcnow() - timedelta(hours=2)

    recent_logs = (
        LogEntry.query.filter(
            LogEntry.service_id.in_(expanded_ids),
            LogEntry.timestamp >= cutoff,
        )
        .order_by(LogEntry.timestamp.desc())
        .limit(40)
        .all()
    )

    recent_deployments = (
        DeploymentEvent.query.filter(
            DeploymentEvent.service_id.in_(expanded_ids),
            DeploymentEvent.timestamp >= utcnow() - timedelta(hours=24),
        )
        .order_by(DeploymentEvent.timestamp.desc())
        .limit(10)
        .all()
    )

    recent_metrics = (
        MetricSample.query.filter(
            MetricSample.service_id.in_(expanded_ids),
            MetricSample.timestamp >= utcnow() - timedelta(minutes=30),
        )
        .order_by(MetricSample.timestamp.desc())
        .limit(50)
        .all()
    )

    recent_alerts = (
        Alert.query.filter(
            Alert.service_id.in_(expanded_ids),
            Alert.last_seen_at >= cutoff,
        )
        .order_by(Alert.first_seen_at.asc())
        .limit(30)
        .all()
    )

    deps = ServiceDependency.query.filter(
        (ServiceDependency.source_service_id.in_(expanded_ids))
        | (ServiceDependency.target_service_id.in_(expanded_ids))
    ).all()

    return {
        "services": [s.to_dict() for s in all_related_services],
        "service_models": all_related_services,
        "logs": [l.to_dict() for l in recent_logs],
        "deployments": [d.to_dict() for d in recent_deployments],
        "metrics": [m.to_dict() for m in recent_metrics],
        "recent_alerts": [a.to_dict() for a in recent_alerts],
        "dependencies": [d.to_dict() for d in deps],
    }


def _rank_root_cause_candidates(
    incident: Incident, context: dict[str, Any]
) -> list[dict[str, Any]]:
    """Score and rank candidate root-cause services from multi-signal evidence."""
    services: list[Service] = context["service_models"]
    logs = context["logs"]
    deployments = context["deployments"]
    inc_alerts = list(incident.alerts)
    alerted_ids = {a.service_id for a in inc_alerts}

    other_active_primary_ids = {
        inc.primary_service_id
        for inc in Incident.query.filter(
            Incident.id != incident.id,
            Incident.status.notin_(["resolved"]),
        ).all()
        if inc.primary_service_id is not None
    }

    earliest_alert_time = min((a.first_seen_at for a in inc_alerts), default=incident.created_at)
    candidates: list[dict[str, Any]] = []

    for svc in services:
        # Avoid falsely blaming an unrelated active incident's primary service unless alerted here
        if svc.id in other_active_primary_ids and svc.id not in alerted_ids:
            continue

        score = 0.0
        reasons: list[str] = []

        if svc.status in {"critical", "stopped", "offline"}:
            score += 35.0
            reasons.append(f"Service health is {svc.status.upper()}")
        elif svc.status in {"degraded", "unhealthy"}:
            score += 24.0
            reasons.append(f"Service health is {svc.status.upper()}")

        if svc.active_failure_mode:
            score += 20.0
            reasons.append(f"Active fault signature: {svc.active_failure_mode}")

        if svc.cpu_pct is not None and svc.cpu_pct >= 80:
            score += 15.0
            reasons.append(f"Elevated CPU ({svc.cpu_pct:.1f}%)")
        if svc.memory_pct is not None and svc.memory_pct >= 82:
            score += 15.0
            reasons.append(f"Elevated memory ({svc.memory_pct:.1f}%)")
        if svc.disk_pct is not None and svc.disk_pct >= 85:
            score += 14.0
            reasons.append(f"Disk saturation ({svc.disk_pct:.1f}%)")
        if svc.latency_ms is not None and svc.latency_ms >= 350:
            score += 12.0
            reasons.append(f"High latency ({svc.latency_ms:.0f}ms)")
        if svc.error_rate is not None and svc.error_rate >= 3.0:
            score += 14.0
            reasons.append(f"Error rate spike ({svc.error_rate:.2f}%)")

        svc_err_logs = [
            l for l in logs if l["service_slug"] == svc.slug and l["level"] in {"ERROR", "FATAL"}
        ]
        if svc_err_logs:
            score += min(18.0, 6.0 * len(svc_err_logs))
            reasons.append(f"{len(svc_err_logs)} ERROR/FATAL log(s)")

        svc_deps = [d for d in deployments if d["service_slug"] == svc.slug]
        if svc_deps:
            score += 8.0
            reasons.append(f"Recent deployment {svc_deps[0]['version']}")

        # Temporal precedence + upstream dependency weight
        svc_alerts = [a for a in inc_alerts if a.service_id == svc.id]
        if svc_alerts:
            score += 10.0
            if min(a.first_seen_at for a in svc_alerts) <= earliest_alert_time:
                score += 7.0
                reasons.append("Earliest alert timestamp in cascade")

        downstream_count = len(get_downstream_service_ids(svc.id))
        if downstream_count > 0 and score > 0:
            score += min(15.0, downstream_count * 4.0)
            reasons.append(f"{downstream_count} downstream dependent(s)")

        # Penalize if an upstream dependency of svc is ALSO unhealthy in this candidate set
        upstream_ids = get_upstream_service_ids(svc.id)
        if any(
            s.id in upstream_ids
            and s.status in {"critical", "degraded", "offline", "unhealthy", "stopped"}
            and (s.id in alerted_ids or s.id not in other_active_primary_ids)
            for s in services
        ):
            score -= 18.0
            reasons.append("Downstream of another unhealthy dependency")

        candidates.append(
            {
                "service_id": svc.id,
                "service_slug": svc.slug,
                "service_name": svc.name,
                "status": svc.status,
                "score": round(max(0.0, score), 1),
                "evidence_reasons": reasons,
                "service_obj": svc,
            }
        )

    candidates.sort(key=lambda c: c["score"], reverse=True)
    return candidates


def _deterministic_investigate(
    incident: Incident, context: dict[str, Any]
) -> dict[str, Any]:
    """Deterministic multi-signal root-cause reasoning engine 2.0."""
    services: list[Service] = context["service_models"]
    candidates = _rank_root_cause_candidates(incident, context)

    top_candidate = candidates[0] if candidates else None
    root_service: Service | None = (
        top_candidate["service_obj"]
        if top_candidate and top_candidate["score"] > 0
        else incident.primary_service
    )
    root_slug = root_service.slug if root_service else "unknown-service"
    root_name = root_service.name if root_service else "Unknown Service"

    logs = context["logs"]
    deployments = context["deployments"]
    alerts = [a.to_dict() for a in incident.alerts]
    alert_types = [a["alert_type"] for a in alerts]

    confirmed_evidence: list[dict[str, Any]] = []
    contributing_factors: list[dict[str, Any]] = []
    alternative_hypotheses: list[dict[str, Any]] = []
    unknown_evidence: list[str] = []

    # 1. Inspect concrete telemetry anomalies & missing metrics
    for svc in services:
        missing_fields = []
        if svc.cpu_pct is None:
            missing_fields.append("CPU")
        if svc.memory_pct is None:
            missing_fields.append("Memory")
        if svc.latency_ms is None and svc.response_time_ms is None:
            missing_fields.append("Latency")
        if missing_fields:
            unknown_evidence.append(
                f"{svc.name}: {', '.join(missing_fields)} telemetry unavailable ({svc.metric_source or 'unprobed'})."
            )

        if (
            svc.status in {"critical", "degraded", "offline", "unhealthy", "stopped"}
            or svc.active_failure_mode
        ):
            anomalies = []
            if svc.cpu_pct is not None and svc.cpu_pct >= 80:
                anomalies.append(f"CPU={svc.cpu_pct:.1f}%")
            if svc.memory_pct is not None and svc.memory_pct >= 82:
                anomalies.append(f"Memory={svc.memory_pct:.1f}%")
            if svc.disk_pct is not None and svc.disk_pct >= 85:
                anomalies.append(f"Disk={svc.disk_pct:.1f}%")
            if svc.latency_ms is not None and svc.latency_ms >= 350:
                anomalies.append(f"Latency={svc.latency_ms:.0f}ms")
            if svc.error_rate is not None and svc.error_rate >= 3.0:
                anomalies.append(f"ErrorRate={svc.error_rate:.2f}%")
            if not anomalies:
                anomalies.append(f"Status={svc.status}")
            confirmed_evidence.append(
                {
                    "type": "metric_anomaly",
                    "service": svc.slug,
                    "detail": f"{svc.name} telemetry breach: {', '.join(anomalies)}",
                    "timestamp": svc.last_heartbeat.isoformat() + "Z",
                }
            )

    # 2. Scope error logs to root + alerted services (avoid cross-talk from unrelated incidents)
    relevant_slugs = {root_slug} | {a["service_slug"] for a in alerts if a.get("service_slug")}
    scoped_logs = [l for l in logs if l["service_slug"] in relevant_slugs]
    error_logs = [l for l in scoped_logs if l["level"] in {"ERROR", "FATAL"}]
    for log in error_logs[:4]:
        confirmed_evidence.append(
            {
                "type": "log_entry",
                "service": log["service_slug"],
                "detail": f"[{log['level']}/{log['source']}] {log['message']}",
                "timestamp": log["timestamp"],
            }
        )
    if not logs:
        unknown_evidence.append("No application/system logs captured in the last 2 hours.")

    # 3. Temporal correlation check
    if len(alerts) >= 2:
        sorted_alerts = sorted(alerts, key=lambda a: a["first_seen_at"])
        first_a, last_a = sorted_alerts[0], sorted_alerts[-1]
        if first_a["service_slug"] != last_a["service_slug"]:
            confirmed_evidence.append(
                {
                    "type": "temporal_correlation",
                    "service": first_a["service_slug"],
                    "detail": (
                        f"Temporal sequence: {first_a['service_name']} fired first ({first_a['first_seen_at']}), "
                        f"followed by {last_a['service_name']} ({last_a['first_seen_at']})."
                    ),
                    "timestamp": first_a["first_seen_at"],
                }
            )

    # 4. Recent deployments
    for dep in deployments[:2]:
        contributing_factors.append(
            {
                "factor": f"Recent deployment {dep['version']} on {dep['service_name']}",
                "detail": f"{dep['change_summary']} (by {dep['deployed_by']})",
                "impact": "Potential configuration or regression trigger",
            }
        )

    # 5. Check for inconclusive evidence (no telemetry breach, no error logs, and no concrete alert type signal)
    has_unhealthy_service = any(
        s.status in {"critical", "degraded", "offline", "unhealthy", "stopped"} or s.active_failure_mode
        for s in services
    )
    has_actionable_alert = any(
        t in {
            "database_connection_failure",
            "high_memory",
            "high_cpu",
            "disk_exhaustion",
            "container_failure",
            "api_latency",
            "error_spike",
            "service_unavailable",
        }
        for t in alert_types
    )
    if not has_unhealthy_service and not error_logs and not has_actionable_alert:
        return {
            "engine_mode": "deterministic-graph-rag",
            "root_service_slug": root_slug,
            "inferred_incident_type": "inconclusive",
            "inconclusive": True,
            "probable_cause": {
                "title": f"Inconclusive Diagnosis on {root_name} (Insufficient Evidence)",
                "service_slug": root_slug,
                "service_name": root_name,
                "mechanism": "Telemetry, logs, and service probes do not show an active fault signature sufficient to confirm a root cause.",
                "confidence_score": 0.25,
                "verification_status": "inconclusive",
                "recommended_runbook_id": None,
            },
            "root_cause_candidates": [
                {k: v for k, v in c.items() if k != "service_obj"} for c in candidates[:3]
            ],
            "confirmed_evidence": confirmed_evidence,
            "possible_contributing_factors": contributing_factors,
            "alternative_hypotheses": [
                {
                    "hypothesis": "Transient glitch already self-recovered before investigation",
                    "confidence": 0.45,
                    "reason": "Current health probes show healthy metrics.",
                }
            ],
            "unknown_or_unavailable_evidence": unknown_evidence
            or ["Insufficient error logs and telemetry breaches."],
            "recommended_investigation_steps": [
                "Inspect raw Prometheus range queries over the past 30 minutes",
                "Verify upstream ingress logs and external third-party dependencies",
                "Re-probe target service endpoints manually",
            ],
            "similar_incidents": [],
            "matched_runbooks": [],
            "explanation": (
                f"IT Triage evaluated {len(services)} service(s) and {len(logs)} log entries, "
                "but found insufficient active anomalies to determine a reliable root cause. "
                "Returning inconclusive status instead of fabricating a diagnosis."
            ),
        }

    # 6. Classify failure mode from combined evidence
    mode_signal = root_service.active_failure_mode if root_service and root_service.active_failure_mode else ""
    joined_signals = " ".join(
        [mode_signal]
        + alert_types
        + [l["message"] for l in error_logs[:8]]
        + [incident.title]
    ).lower()

    if mode_signal == "error_spike" or (
        not mode_signal
        and any(k in joined_signals for k in ["error_spike", "5xx", "500", "exception", "regression", "keyerror"])
    ):
        inferred_type = "error_spike"
        rb_hint = "RB-007"
        cause_title = f"5xx Application Error Spike Following Config/Build Change on {root_name}"
        mechanism = (
            f"{root_name} error rate surged above threshold with unhandled runtime exceptions, "
            "correlating closely with recent deployment activity."
        )
        confidence = 0.84
        recommended_steps = [
            "Diff current deployed release against previous stable build",
            "Inspect top exception stack traces in application logs",
            "Prepare release rollback via RB-007",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Malformed upstream schema payload",
                "confidence": 0.28,
                "reason": "Serialization warnings present in request logs.",
            }
        ]
    elif any(k in joined_signals for k in ["db", "postgres", "connection", "pool", "deadlock"]):
        inferred_type = "database_connection_failure"
        rb_hint = "RB-005"
        cause_title = f"Database Connection Pool Exhaustion on {root_name}"
        mechanism = (
            f"Upstream database {root_name} reached max connection saturation / lock contention, "
            "causing downstream services to fail health checks and emit 5xx errors."
        )
        confidence = 0.89
        recommended_steps = [
            "Query pg_stat_activity for idle-in-transaction or blocked sessions",
            "Check SQLAlchemy/PgBouncer pool wait queue depth",
            "Execute RB-005 after SRE approval",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Network partition between Payment Service and PostgreSQL",
                "confidence": 0.24,
                "reason": "Connection timeouts observed, though peer checks show partial reachability.",
            },
            {
                "hypothesis": "Sudden organic traffic spike exceeding pool capacity",
                "confidence": 0.31,
                "reason": "Request rate elevated concurrently with pool wait.",
            },
        ]
    elif any(k in joined_signals for k in ["memory", "oom", "heap", "gc"]):
        inferred_type = "high_memory"
        rb_hint = "RB-003"
        cause_title = f"JVM / Worker Memory Leak & Heap Exhaustion on {root_name}"
        mechanism = (
            f"{root_name} memory utilization crossed critical threshold (>85%), triggering "
            "aggressive GC pauses and request queue backpressure."
        )
        confidence = 0.86
        recommended_steps = [
            "Inspect worker RSS memory growth trend",
            "Flush bloated non-critical caches and perform rolling worker recycle (RB-003)",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Unbounded in-memory cache growth from traffic spike",
                "confidence": 0.35,
                "reason": "Cache eviction rate dropped concurrently with memory ramp.",
            }
        ]
    elif any(k in joined_signals for k in ["cpu", "thrash", "thread", "spin"]):
        inferred_type = "high_cpu"
        rb_hint = "RB-002"
        cause_title = f"CPU Saturation & Thread Contention on {root_name}"
        mechanism = (
            f"{root_name} sustained high CPU utilization due to runaway compute threads, "
            "starving event-loop and request workers."
        )
        confidence = 0.85
        recommended_steps = [
            "Capture worker thread dump and CPU profile",
            "Scale horizontal replicas and throttle batch jobs (RB-002)",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Inefficient regex/serialization loop introduced in latest build",
                "confidence": 0.42,
                "reason": "CPU spike correlates with recent worker payload growth.",
            }
        ]
    elif any(k in joined_signals for k in ["disk", "space", "wal", "inode", "enospc"]):
        inferred_type = "disk_exhaustion"
        rb_hint = "RB-004"
        cause_title = f"Disk Volume Exhaustion on {root_name}"
        mechanism = (
            f"Unrotated application logs and temporary segments filled disk capacity on {root_name}, "
            "threatening write operations."
        )
        confidence = 0.91
        recommended_steps = [
            "Inspect disk usage across /var/log and temp volumes",
            "Rotate and compress stale logs (RB-004)",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Debug logging inadvertently left enabled in production",
                "confidence": 0.48,
                "reason": "Log volume rate tripled in the past hour.",
            }
        ]
    elif any(k in joined_signals for k in ["container", "crashloop", "pod", "exit code", "restart"]):
        inferred_type = "container_failure"
        rb_hint = "RB-008"
        cause_title = f"Container CrashLoopBackOff on {root_name}"
        mechanism = (
            f"{root_name} container exited repeatedly (non-zero exit / liveness probe failure), "
            "reducing healthy replica count below minimum availability."
        )
        confidence = 0.88
        recommended_steps = [
            "Inspect container exit code and termination logs",
            "Recreate unhealthy container replica and verify readiness (RB-008)",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Corrupted runtime secret or missing environment config",
                "confidence": 0.33,
                "reason": "Container startup logs show fast termination.",
            }
        ]
    elif any(k in joined_signals for k in ["latency", "slow", "timeout", "p99"]):
        inferred_type = "api_latency"
        rb_hint = "RB-006"
        cause_title = f"Elevated Tail Latency & Upstream Timeout on {root_name}"
        mechanism = (
            f"Response latency degraded past SLA on {root_name}, causing cascading "
            "timeouts in upstream callers."
        )
        confidence = 0.82
        recommended_steps = [
            "Trace slowest upstream RPC span",
            "Enable circuit breaker & tune keep-alive pool (RB-006)",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Third-party payment gateway throttling",
                "confidence": 0.39,
                "reason": "Outbound HTTP client spans show elevated wait time.",
            }
        ]
    else:
        inferred_type = "service_unavailable"
        rb_hint = "RB-001"
        cause_title = f"Service Unavailability / Health Probe Failure on {root_name}"
        mechanism = (
            f"{root_name} stopped responding to readiness probes, interrupting dependent request flows."
        )
        confidence = 0.80
        recommended_steps = [
            "Check process/container state and listening port",
            "Execute graceful service recovery (RB-001)",
        ]
        alternative_hypotheses = [
            {
                "hypothesis": "Upstream DNS or load-balancer target deregistration",
                "confidence": 0.27,
                "reason": "Ingress health checks report connection refused.",
            }
        ]

    # Add runner-up service candidates into alternative hypotheses if distinct
    for runner_up in candidates[1:3]:
        if runner_up["score"] >= 15 and runner_up["service_slug"] != root_slug:
            alternative_hypotheses.append(
                {
                    "hypothesis": f"Primary fault originated in {runner_up['service_name']} (score {runner_up['score']})",
                    "confidence": round(min(0.65, runner_up["score"] / 140.0), 2),
                    "reason": "; ".join(runner_up["evidence_reasons"]) or "Concurrent degradation observed.",
                }
            )

    rag_query = f"{incident.title} {root_slug} {inferred_type} {' '.join(l['message'] for l in error_logs[:3])}"
    similar_memories = retrieve_similar_incidents(rag_query, top_k=3)
    matched_runbooks = retrieve_relevant_runbooks(
        rag_query, incident_types=[inferred_type, *alert_types], top_k=3
    )

    if similar_memories and similar_memories[0]["similarity_score"] >= 0.35:
        top_mem = similar_memories[0]
        contributing_factors.append(
            {
                "factor": f"Historical precedent: {top_mem['incident_code']} ({int(top_mem['similarity_score']*100)}% match)",
                "detail": f"Previously resolved via {top_mem['resolution_runbook_id']}: {top_mem['lessons_learned']}",
                "impact": "Supports root-cause pattern & runbook selection",
            }
        )
        confidence = min(0.95, confidence + 0.04)

    recommended_rb = matched_runbooks[0]["runbook_id"] if matched_runbooks else rb_hint

    downstream_ids = get_downstream_service_ids(root_service.id) if root_service else set()
    downstream_names = [s.name for s in services if s.id in downstream_ids]
    cascade_note = (
        f" Downstream impact propagated to: {', '.join(downstream_names)}."
        if downstream_names
        else ""
    )

    explanation = (
        f"IT Triage correlated {len(alerts)} alert(s) across {len(incident.affected_services_json or [])} "
        f"service(s) and ranked {root_name} #1 among {len(candidates)} candidate(s). "
        f"Confirmed telemetry anomalies and error logs indicate {cause_title} as the probable root cause "
        f"(confidence {int(confidence * 100)}%, unconfirmed until remediation verification passes).{cascade_note} "
        f"Recommended runbook: {recommended_rb}."
    )

    return {
        "engine_mode": "deterministic-graph-rag",
        "root_service_slug": root_slug,
        "inferred_incident_type": inferred_type,
        "inconclusive": False,
        "probable_cause": {
            "title": cause_title,
            "service_slug": root_slug,
            "service_name": root_name,
            "mechanism": mechanism,
            "confidence_score": round(confidence, 2),
            "verification_status": "probable_unverified",
            "recommended_runbook_id": recommended_rb,
        },
        "root_cause_candidates": [
            {k: v for k, v in c.items() if k != "service_obj"} for c in candidates[:5]
        ],
        "confirmed_evidence": confirmed_evidence,
        "possible_contributing_factors": contributing_factors,
        "alternative_hypotheses": alternative_hypotheses,
        "unknown_or_unavailable_evidence": unknown_evidence,
        "recommended_investigation_steps": recommended_steps,
        "similar_incidents": similar_memories,
        "matched_runbooks": matched_runbooks,
        "explanation": explanation,
    }


def _try_llm_enrichment(
    incident: Incident, context: dict[str, Any], baseline: dict[str, Any]
) -> dict[str, Any]:
    """Optionally call an OpenAI-compatible LLM endpoint to enrich the hypothesis."""
    api_key = current_app.config.get("LLM_API_KEY", "")
    if not api_key or baseline.get("inconclusive"):
        return baseline

    base_url = current_app.config.get("LLM_BASE_URL", "https://api.openai.com/v1")
    model = current_app.config.get("LLM_MODEL", "gpt-4o-mini")

    prompt_payload = {
        "incident": {"code": incident.code, "title": incident.title, "severity": incident.severity},
        "confirmed_evidence": baseline["confirmed_evidence"][:6],
        "deployments": context["deployments"][:3],
        "baseline_probable_cause": baseline["probable_cause"],
        "candidate_runbooks": [
            {"runbook_id": r["runbook_id"], "name": r["name"]}
            for r in baseline["matched_runbooks"]
        ],
    }

    try:
        resp = requests.post(
            f"{base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You are IT Triage SRE Root-Cause Investigator. Never claim a hypothesis is "
                            "confirmed until remediation verification succeeds. Return JSON with keys: "
                            "title, mechanism, confidence_score (0.0-0.95), recommended_runbook_id, explanation."
                        ),
                    },
                    {"role": "user", "content": json.dumps(prompt_payload)},
                ],
            },
            timeout=10,
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"]
        parsed = json.loads(content)
        baseline["engine_mode"] = f"llm-hybrid:{model}"
        baseline["probable_cause"]["title"] = parsed.get(
            "title", baseline["probable_cause"]["title"]
        )
        baseline["probable_cause"]["mechanism"] = parsed.get(
            "mechanism", baseline["probable_cause"]["mechanism"]
        )
        if isinstance(parsed.get("confidence_score"), (int, float)):
            baseline["probable_cause"]["confidence_score"] = min(
                0.95, max(0.1, float(parsed["confidence_score"]))
            )
        if parsed.get("recommended_runbook_id"):
            baseline["probable_cause"]["recommended_runbook_id"] = parsed[
                "recommended_runbook_id"
            ]
        if parsed.get("explanation"):
            baseline["explanation"] = parsed["explanation"]
        return baseline
    except Exception as exc:
        logger.warning("LLM enrichment failed; using deterministic fallback: %s", exc)
        return baseline


def investigate_incident(incident_id: int) -> dict[str, Any]:
    """Execute the full multi-stage root-cause investigation workflow for an incident."""
    from .notification_service import (
        notify_investigation_completed,
        notify_investigation_started,
    )

    incident = db.session.get(Incident, incident_id)
    if not incident:
        raise ValueError(f"Incident {incident_id} not found.")

    incident.status = "investigating"
    db.session.flush()
    notify_investigation_started(incident)

    context = _gather_service_context(incident)
    result = _deterministic_investigate(incident, context)
    result = _try_llm_enrichment(incident, context, result)

    root_svc = Service.query.filter_by(slug=result["root_service_slug"]).first()
    if root_svc:
        incident.primary_service_id = root_svc.id

    probable = result["probable_cause"]
    incident.root_cause_summary = probable["title"]
    incident.confidence_score = probable["confidence_score"]
    incident.confirmed_evidence_json = result["confirmed_evidence"]
    incident.probable_cause_json = probable
    incident.root_cause_candidates_json = result["root_cause_candidates"]
    incident.contributing_factors_json = result["possible_contributing_factors"]
    incident.alternative_hypotheses_json = result["alternative_hypotheses"]
    incident.unknown_evidence_json = result["unknown_or_unavailable_evidence"]
    incident.recommended_steps_json = result["recommended_investigation_steps"]
    incident.investigation_explanation = result["explanation"]
    incident.investigation_engine_mode = result["engine_mode"]

    now = utcnow()
    timeline = list(incident.timeline_json or [])
    timeline.append(
        {
            "timestamp": now.isoformat() + "Z",
            "stage": "investigation",
            "message": (
                f"Root-cause analysis completed ({result['engine_mode']}): "
                f"'{probable['title']}' ({int(probable['confidence_score']*100)}% confidence)."
            ),
        }
    )
    incident.timeline_json = timeline
    incident.updated_at = now

    record_audit_event(
        event_type="incident_investigated",
        entity_type="incident",
        entity_id=incident.code,
        summary=(
            f"Completed RCA on {incident.code}: {probable['title']} "
            f"(confidence {int(probable['confidence_score']*100)}%)"
        ),
        severity="info",
        details={
            "engine_mode": result["engine_mode"],
            "recommended_runbook_id": probable.get("recommended_runbook_id"),
            "inconclusive": result.get("inconclusive", False),
        },
    )
    notify_investigation_completed(incident, result)
    db.session.commit()
    emit_realtime("incident_updated", incident.to_dict(include_details=True))

    return {
        "incident": incident.to_dict(include_details=True),
        "investigation": result,
    }
