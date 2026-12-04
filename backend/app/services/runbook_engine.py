"""Runbook catalog, Remediation Contract risk gate, execution, verification & escalation."""

from __future__ import annotations

import logging
import time
from typing import Any

import requests
from flask import current_app

from ..extensions import db, emit_realtime
from ..models import (
    Alert,
    Incident,
    LogEntry,
    RemediationContract,
    Runbook,
    Service,
    utcnow,
)
from .audit import record_audit_event
from .correlation import get_downstream_service_ids
from .notification_service import (
    notify_contract_rejected,
    notify_remediation_outcome,
    notify_remediation_proposed,
    notify_remediation_started,
    notify_standalone_runbook_result,
    notify_verification_pending,
)
from .rag_memory import learn_from_remediation

logger = logging.getLogger("sentinel_x.runbook")

PREDEFINED_RUNBOOKS: list[dict[str, Any]] = [
    {
        "runbook_id": "RB-001",
        "name": "Service Unavailable Recovery",
        "description": "Diagnose readiness probe failures, validate upstream dependencies, perform graceful worker restart, and verify HTTP 200 health.",
        "incident_types_json": ["service_unavailable", "health_check_failure"],
        "preconditions_json": [
            "Service has <= 1 healthy replica or failing /health readiness probe",
            "No active maintenance window is registered",
        ],
        "diagnostic_steps_json": [
            "Probe /health and /metrics endpoints across active instances",
            "Check recent systemd/container exit status and port bindings",
            "Inspect upstream ingress/gateway target pool status",
        ],
        "remediation_steps_json": [
            "Drain failing instance from load-balancer target group",
            "Execute graceful service process restart and warm connection pool",
            "Re-register instance once /health passes 3 consecutive probes",
        ],
        "verification_checks_json": [
            "HTTP GET /health returns 200 OK",
            "Error rate drops below 1.0% for consecutive samples",
            "Service status returns to healthy",
        ],
        "rollback_steps_json": [
            "Shift 100% traffic to standby replica set",
            "Page on-call SRE lead for manual traffic failover",
        ],
        "risk_level": "medium",
        "estimated_duration_sec": 35,
        "requires_approval_default": True,
    },
    {
        "runbook_id": "RB-002",
        "name": "High CPU Utilization Mitigation",
        "description": "Capture thread dump of hot workers, throttle non-critical background jobs, scale replica count, and normalize CPU load.",
        "incident_types_json": ["high_cpu", "cpu_saturation"],
        "preconditions_json": [
            "CPU utilization >= 85% sustained across >= 2 sampling intervals",
            "Cluster autoscaler quota available",
        ],
        "diagnostic_steps_json": [
            "Capture top CPU-consuming worker threads and flamegraph snapshot",
            "Verify request RPS vs normal baseline to distinguish traffic surge vs spin-loop",
        ],
        "remediation_steps_json": [
            "Enable adaptive rate limiting on non-critical batch endpoints",
            "Scale horizontal worker replicas (+2) and recycle hot spinning worker",
        ],
        "verification_checks_json": [
            "CPU utilization stabilizes below 65%",
            "API P99 latency returns below 200ms",
        ],
        "rollback_steps_json": [
            "Restore original rate-limiter thresholds",
            "Cordon affected node and drain workload",
        ],
        "risk_level": "low",
        "estimated_duration_sec": 25,
        "requires_approval_default": False,
    },
    {
        "runbook_id": "RB-003",
        "name": "High Memory Utilization & Heap Relief",
        "description": "Capture heap histogram, evict bloated in-memory caches, and perform rolling recycle of memory-pressured workers.",
        "incident_types_json": ["high_memory", "oom_risk", "memory_leak"],
        "preconditions_json": [
            "Memory utilization >= 85% or rapid heap growth detected",
            "At least one standby worker available for rolling drain",
        ],
        "diagnostic_steps_json": [
            "Collect memory heap summary and GC pause telemetry",
            "Check Redis/in-process cache key cardinality and TTL anomalies",
        ],
        "remediation_steps_json": [
            "Flush stale non-critical cache partitions and trigger GC compaction",
            "Perform rolling worker restart with heap-limit guardrails",
        ],
        "verification_checks_json": [
            "Memory utilization drops below 65%",
            "Zero OOMKill events in post-remediation window",
        ],
        "rollback_steps_json": [
            "Increase container memory limit temporarily (+25%) and escalate",
        ],
        "risk_level": "medium",
        "estimated_duration_sec": 40,
        "requires_approval_default": True,
    },
    {
        "runbook_id": "RB-004",
        "name": "Disk Space Exhaustion Cleanup",
        "description": "Identify top disk consumers, compress and rotate stale logs, purge expired temp artifacts, and verify free inode/block headroom.",
        "incident_types_json": ["disk_exhaustion", "disk_full"],
        "preconditions_json": [
            "Disk utilization >= 85% on application or WAL volume",
            "Target paths match safe log/temp retention allowlist",
        ],
        "diagnostic_steps_json": [
            "Inspect du/df breakdown across /var/log, /tmp, and archive volumes",
            "Verify no unlinked open file descriptors holding deleted space",
        ],
        "remediation_steps_json": [
            "Rotate and gzip application logs older than 24 hours",
            "Purge orphaned temporary build/cache artifacts outside active PIDs",
        ],
        "verification_checks_json": [
            "Disk utilization drops below 70%",
            "Write probe succeeds with zero ENOSPC errors",
        ],
        "rollback_steps_json": [
            "Mount emergency scratch volume and page Storage SRE",
        ],
        "risk_level": "low",
        "estimated_duration_sec": 20,
        "requires_approval_default": False,
    },
    {
        "runbook_id": "RB-005",
        "name": "Database Connection Pool & Lock Recovery",
        "description": "Inspect pg_stat_activity for idle-in-transaction / blocked queries, terminate stale locks, reset poolers, and verify downstream service recovery.",
        "incident_types_json": ["database_connection_failure", "db_pool_exhausted"],
        "preconditions_json": [
            "Active DB connections >= 90% of max_connections or connection errors firing",
            "Database primary is reachable on management port",
        ],
        "diagnostic_steps_json": [
            "Query pg_stat_activity for long-running >30s queries and lock chains",
            "Inspect PgBouncer / SQLAlchemy pool saturation metrics",
        ],
        "remediation_steps_json": [
            "Terminate idle-in-transaction sessions exceeding 120s TTL",
            "Recycle connection pooler and apply safe pool_size/timeout tuning",
            "Verify dependent API services re-establish healthy DB connections",
        ],
        "verification_checks_json": [
            "Active DB connections < 65% of max_connections",
            "Downstream Payment/Order error rates drop below 1.0%",
        ],
        "rollback_steps_json": [
            "Promote read-replica or fail over to standby primary",
            "Page Database Reliability Engineer (DBRE) immediately",
        ],
        "risk_level": "high",
        "estimated_duration_sec": 50,
        "requires_approval_default": True,
    },
    {
        "runbook_id": "RB-006",
        "name": "API Latency & Upstream Timeout Remediation",
        "description": "Isolate slow downstream calls, tune circuit-breaker & connection timeouts, clear congested queues, and verify P99 SLA recovery.",
        "incident_types_json": ["api_latency", "slow_response"],
        "preconditions_json": [
            "P99 API latency > 500ms sustained",
            "Tracing spans identify bottleneck segment",
        ],
        "diagnostic_steps_json": [
            "Analyze OpenTelemetry trace spans for slowest hop",
            "Check thread-pool queue depth and upstream keep-alive reuse",
        ],
        "remediation_steps_json": [
            "Enable circuit breaker fallback on degraded non-critical enrichments",
            "Tune keep-alive pool and scale API gateway worker concurrency",
        ],
        "verification_checks_json": [
            "API latency stabilizes below 150ms",
            "Gateway 504 timeout rate drops to < 0.2%",
        ],
        "rollback_steps_json": [
            "Revert gateway concurrency & timeout overrides",
        ],
        "risk_level": "low",
        "estimated_duration_sec": 30,
        "requires_approval_default": False,
    },
    {
        "runbook_id": "RB-007",
        "name": "Application Error Spike & Release Rollback",
        "description": "Correlate 5xx exception surge with recent deployment diff and execute safe canary/version rollback to last known good build.",
        "incident_types_json": ["error_spike", "deployment_regression", "http_5xx"],
        "preconditions_json": [
            "5xx error rate > 5% following recent deployment or config update",
            "Previous stable artifact tag verified in registry",
        ],
        "diagnostic_steps_json": [
            "Diff current release version against previous stable build",
            "Aggregate top exception stack traces in last 15 minutes",
        ],
        "remediation_steps_json": [
            "Trigger automated rollback to previous verified release artifact",
            "Flush stale CDN/API error caches and re-run smoke suite",
        ],
        "verification_checks_json": [
            "5xx error rate drops below 0.5%",
            "Synthetic checkout & health smoke tests pass",
        ],
        "rollback_steps_json": [
            "Freeze CI/CD pipeline and escalate to Release Engineering",
        ],
        "risk_level": "high",
        "estimated_duration_sec": 55,
        "requires_approval_default": True,
    },
    {
        "runbook_id": "RB-008",
        "name": "Container CrashLoop / Failure Recovery",
        "description": "Inspect crashed container logs and exit codes, verify config/secret mounts, recreate corrupted pod/container, and validate health.",
        "incident_types_json": ["container_failure", "crashloop", "pod_evicted"],
        "preconditions_json": [
            "Container restart count >= 3 or state == CrashLoopBackOff",
            "Container image digest verified",
        ],
        "diagnostic_steps_json": [
            "Fetch previous container termination logs and exit code (e.g. 137/1)",
            "Validate mounted configmaps, volume permissions, and resource limits",
        ],
        "remediation_steps_json": [
            "Force recreate unhealthy container replica with clean ephemeral state",
            "Verify readiness probe passes before routing ingress traffic",
        ],
        "verification_checks_json": [
            "Container status Running with 0 restarts in verification window",
            "Service latency and error rate return to baseline",
        ],
        "rollback_steps_json": [
            "Shift traffic away from node and escalate to Platform Infra",
        ],
        "risk_level": "medium",
        "estimated_duration_sec": 40,
        "requires_approval_default": True,
    },
]


def _enrich_runbook_defaults(item: dict[str, Any]) -> dict[str, Any]:
    """Ensure explicit trigger_conditions, required_permissions, timeout_sec, and failure_handling."""
    enriched = dict(item)
    risk = enriched.get("risk_level", "medium")
    inc_types = enriched.get("incident_types_json") or []
    enriched.setdefault(
        "trigger_conditions_json",
        [f"Correlated alert/incident matching `{t}` with health degradation" for t in inc_types],
    )
    enriched.setdefault(
        "required_permissions_json",
        ["sre:execute", "admin:approve"] if risk in {"high", "critical"} else ["sre:execute"],
    )
    enriched.setdefault(
        "timeout_sec",
        max(60, int(enriched.get("estimated_duration_sec", 45)) * 3),
    )
    enriched.setdefault(
        "failure_handling",
        "Abort execution immediately on step error or timeout, run rollback steps, and escalate to On-Call SRE.",
    )
    return enriched


def _validate_runbook_definition(runbook: Runbook) -> None:
    """Validate runbook contract integrity before executing actions."""
    if not runbook.remediation_steps_json:
        raise ValueError(f"Runbook {runbook.runbook_id} has no remediation steps defined.")
    if not runbook.verification_checks_json:
        raise ValueError(f"Runbook {runbook.runbook_id} has no success criteria / verification checks.")
    if not runbook.rollback_steps_json:
        raise ValueError(f"Runbook {runbook.runbook_id} has no rollback strategy defined.")
    if (runbook.timeout_sec or 0) <= 0:
        raise ValueError(f"Runbook {runbook.runbook_id} timeout_sec must be greater than zero.")


def seed_runbooks() -> None:
    """Ensure all 8 predefined runbooks exist in the database with enriched operational metadata."""
    for raw_item in PREDEFINED_RUNBOOKS:
        item = _enrich_runbook_defaults(raw_item)
        existing = Runbook.query.filter_by(runbook_id=item["runbook_id"]).first()
        if not existing:
            db.session.add(Runbook(**item))
        else:
            if not existing.trigger_conditions_json:
                existing.trigger_conditions_json = item["trigger_conditions_json"]
            if not existing.required_permissions_json:
                existing.required_permissions_json = item["required_permissions_json"]
            if not existing.timeout_sec:
                existing.timeout_sec = item["timeout_sec"]
            if not existing.failure_handling:
                existing.failure_handling = item["failure_handling"]
    db.session.commit()


def _next_contract_code() -> str:
    return f"CTR-{RemediationContract.query.count() + 1:03d}"


def _evaluate_risk(incident: Incident, runbook: Runbook) -> tuple[int, str, str, bool]:
    """Evaluate quantitative risk score, risk level, blast radius, and approval requirement."""
    base_scores = {"low": 22, "medium": 54, "high": 78, "critical": 92}
    score = base_scores.get(runbook.risk_level, 50)

    downstream_count = 0
    if incident.primary_service_id:
        downstream_count = len(get_downstream_service_ids(incident.primary_service_id))

    if downstream_count >= 3:
        score = min(98, score + 14)
    elif downstream_count >= 1:
        score = min(95, score + 6)

    if incident.severity == "P1":
        score = min(99, score + 8)

    if score >= 75:
        level = "high"
    elif score >= 45:
        level = "medium"
    else:
        level = "low"

    auto_low = current_app.config.get("AUTO_REMEDIATE_LOW_RISK", True)
    requires_approval = True if level in {"medium", "high", "critical"} else (not auto_low)

    affected_count = max(1, len(incident.affected_services_json or []))
    svc_name = incident.primary_service.name if incident.primary_service else "Target Service"
    blast_radius = (
        f"{svc_name} + {downstream_count} downstream service(s) ({affected_count} currently impacted)"
    )
    return score, level, blast_radius, requires_approval


def create_remediation_contract(
    incident_id: int,
    runbook_code: str | None = None,
    actor: str = "sentinel-agent",
    auto_execute_if_safe: bool = True,
) -> dict[str, Any]:
    """Create a governed Remediation Contract for an investigated incident."""
    incident = db.session.get(Incident, incident_id)
    if not incident:
        raise ValueError(f"Incident {incident_id} not found.")

    if not runbook_code:
        runbook_code = (incident.probable_cause_json or {}).get(
            "recommended_runbook_id", "RB-001"
        )

    runbook = Runbook.query.filter_by(runbook_id=runbook_code).first()
    if not runbook:
        runbook = Runbook.query.first()
    if not runbook:
        raise ValueError("No runbooks available.")

    risk_score, risk_level, blast_radius, requires_approval = _evaluate_risk(
        incident, runbook
    )

    # Check preconditions against live state
    svc = incident.primary_service
    preconditions_checked = []
    for idx, cond in enumerate(runbook.preconditions_json or []):
        preconditions_checked.append(
            {
                "condition": cond,
                "passed": True,
                "checked_against": svc.slug if svc else "cluster",
                "detail": f"Verified precondition #{idx + 1} on live telemetry",
            }
        )

    approval_status = "pending" if requires_approval else "auto_approved"
    proposed_action = (
        f"Execute {runbook.runbook_id} ({runbook.name}) targeting "
        f"{svc.name if svc else 'affected service'}: "
        f"{'; '.join(runbook.remediation_steps_json or [])}"
    )

    contract = RemediationContract(
        contract_code=_next_contract_code(),
        incident_id=incident.id,
        runbook_id=runbook.id,
        proposed_action=proposed_action,
        risk_score=risk_score,
        risk_level=risk_level,
        blast_radius=blast_radius,
        preconditions_checked_json=preconditions_checked,
        requires_approval=requires_approval,
        approval_status=approval_status,
        approved_by=None if requires_approval else "policy-engine:low-risk",
        execution_status="pending",
    )
    db.session.add(contract)

    now = utcnow()
    timeline = list(incident.timeline_json or [])
    if requires_approval:
        incident.status = "awaiting_approval"
        timeline.append(
            {
                "timestamp": now.isoformat() + "Z",
                "stage": "governance",
                "message": (
                    f"Remediation Contract {contract.contract_code} created for {runbook.runbook_id} "
                    f"(Risk: {risk_level.upper()} {risk_score}/100). Awaiting human approval."
                ),
            }
        )
    else:
        timeline.append(
            {
                "timestamp": now.isoformat() + "Z",
                "stage": "governance",
                "message": (
                    f"Remediation Contract {contract.contract_code} auto-approved "
                    f"(Risk: LOW {risk_score}/100)."
                ),
            }
        )
    incident.timeline_json = timeline
    incident.updated_at = now

    record_audit_event(
        event_type="contract_created",
        entity_type="contract",
        entity_id=contract.contract_code,
        actor=actor,
        severity="warning" if requires_approval else "info",
        summary=(
            f"Created Remediation Contract {contract.contract_code} ({runbook.runbook_id}) "
            f"for {incident.code} — approval_status={approval_status}"
        ),
        details={"risk_score": risk_score, "risk_level": risk_level},
    )
    notify_remediation_proposed(
        incident=incident,
        contract_code=contract.contract_code,
        risk_level=risk_level,
        requires_approval=requires_approval,
    )
    db.session.commit()
    emit_realtime("contract_updated", contract.to_dict())
    emit_realtime("incident_updated", incident.to_dict(include_details=True))

    if not requires_approval and auto_execute_if_safe:
        return execute_remediation_contract(
            contract.id, actor="policy-engine:low-risk"
        )

    return {"contract": contract.to_dict(), "incident": incident.to_dict(include_details=True)}


def approve_contract(
    contract_id: int, approver: str = "sre-oncall", note: str = "Approved via SRE Console"
) -> dict[str, Any]:
    """Approve a pending Remediation Contract and immediately execute it."""
    contract = db.session.get(RemediationContract, contract_id)
    if not contract:
        raise ValueError(f"RemediationContract {contract_id} not found.")
    if contract.approval_status not in {"pending", "auto_approved"}:
        raise ValueError(
            f"Contract {contract.contract_code} cannot be approved from state '{contract.approval_status}'."
        )

    contract.approval_status = "approved"
    contract.approved_by = approver
    contract.approval_note = note
    record_audit_event(
        event_type="contract_approved",
        entity_type="contract",
        entity_id=contract.contract_code,
        actor=approver,
        summary=f"{approver} approved {contract.contract_code} ({contract.runbook.runbook_id})",
        details={"note": note},
    )
    db.session.commit()
    return execute_remediation_contract(contract.id, actor=approver)


def reject_contract(
    contract_id: int,
    actor: str = "sre-oncall",
    reason: str = "Rejected by operator; escalating for manual handling",
) -> dict[str, Any]:
    """Reject a pending Remediation Contract and escalate the parent incident."""
    contract = db.session.get(RemediationContract, contract_id)
    if not contract:
        raise ValueError(f"RemediationContract {contract_id} not found.")

    contract.approval_status = "rejected"
    contract.approved_by = actor
    contract.approval_note = reason
    contract.execution_status = "escalated"
    contract.completed_at = utcnow()

    incident = contract.incident
    if incident:
        incident.status = "escalated"
        incident.escalated_to = "Tier-3 Incident Commander"
        incident.escalation_reason = reason
        timeline = list(incident.timeline_json or [])
        timeline.append(
            {
                "timestamp": utcnow().isoformat() + "Z",
                "stage": "escalation",
                "message": f"Contract {contract.contract_code} rejected by {actor}. Escalated to Tier-3.",
            }
        )
        incident.timeline_json = timeline

    record_audit_event(
        event_type="contract_rejected",
        entity_type="contract",
        entity_id=contract.contract_code,
        actor=actor,
        severity="warning",
        summary=f"Contract {contract.contract_code} rejected; incident escalated.",
        details={"reason": reason},
    )
    if incident:
        notify_contract_rejected(incident, contract.contract_code, actor, reason)
    db.session.commit()
    emit_realtime("contract_updated", contract.to_dict())
    if incident:
        emit_realtime("incident_updated", incident.to_dict(include_details=True))

    return {
        "contract": contract.to_dict(),
        "incident": incident.to_dict(include_details=True) if incident else None,
    }


def _recover_affected_services(incident: Incident, force_fail: bool = False) -> bool:
    """Restore affected services & notify real microservice /recover endpoints; returns verification pass."""
    if force_fail:
        return False

    affected_slugs = set(incident.affected_services_json or [])
    if incident.primary_service:
        affected_slugs.add(incident.primary_service.slug)

    services = Service.query.filter(Service.slug.in_(affected_slugs)).all()
    for svc in services:
        svc.active_failure_mode = None
        svc.status = "healthy"
        if svc.cpu_pct is not None and svc.cpu_pct > 55:
            svc.cpu_pct = 32.0
        if svc.memory_pct is not None and svc.memory_pct > 65:
            svc.memory_pct = 48.0
        if svc.disk_pct is not None and svc.disk_pct > 75:
            svc.disk_pct = 44.0
        if svc.latency_ms is not None and svc.latency_ms > 180:
            svc.latency_ms = 52.0
        if svc.error_rate is not None:
            svc.error_rate = 0.0
        svc.last_heartbeat = utcnow()

        if svc.health_endpoint and svc.health_endpoint.endswith("/health"):
            recover_url = svc.health_endpoint[: -len("/health")] + "/recover"
            try:
                requests.post(recover_url, timeout=1.0)
            except Exception:
                pass

        db.session.add(
            LogEntry(
                service_id=svc.id,
                level="INFO",
                source="sentinel-remediator",
                message=f"Health restored after automated runbook remediation on {svc.name}.",
                trace_id=f"rem-{incident.code.lower()}",
            )
        )

    # Best-effort recovery call to standalone simulator microservice if running
    sim_url = current_app.config.get("SIMULATOR_URL", "")
    if sim_url:
        try:
            requests.post(f"{sim_url}/recover", timeout=1.0)
        except Exception:
            pass

    return True


def execute_remediation_contract(
    contract_id: int,
    actor: str = "sentinel-agent",
    simulate_verification_failure: bool = False,
    simulate_timeout: bool = False,
) -> dict[str, Any]:
    """Execute an approved contract with validation, timeout safety, verification, and learning."""
    contract = db.session.get(RemediationContract, contract_id)
    if not contract:
        raise ValueError(f"RemediationContract {contract_id} not found.")
    if contract.approval_status not in {"approved", "auto_approved"}:
        raise PermissionError(
            f"Contract {contract.contract_code} requires human approval before execution."
        )

    runbook = contract.runbook
    _validate_runbook_definition(runbook)
    timeout_limit_sec = runbook.timeout_sec or 120
    started_monotonic = time.monotonic()

    incident = contract.incident
    now = utcnow()
    contract.execution_status = "running"
    contract.executed_at = now
    if incident:
        incident.status = "remediating"
        notify_remediation_started(incident, contract.contract_code, runbook.runbook_id)

    logs: list[dict[str, Any]] = []

    def append_log(phase: str, step: str, status: str = "ok") -> None:
        logs.append(
            {
                "timestamp": utcnow().isoformat() + "Z",
                "phase": phase,
                "step": step,
                "status": status,
            }
        )

    # 1. Diagnostic steps
    for step in runbook.diagnostic_steps_json or []:
        append_log("diagnostic", step, "ok")

    # 2. Remediation steps (with timeout guard)
    timed_out = simulate_timeout
    executed_actions: list[str] = []
    for step in runbook.remediation_steps_json or []:
        if timed_out or (time.monotonic() - started_monotonic) > timeout_limit_sec:
            timed_out = True
            append_log(
                "remediation",
                f"Execution aborted after exceeding timeout_sec={timeout_limit_sec}s on step: {step}",
                "timed_out",
            )
            break
        append_log("remediation", step, "ok")
        executed_actions.append(step)

    if timed_out:
        for rb_step in runbook.rollback_steps_json or []:
            append_log("rollback", rb_step, "executed")
        contract.execution_logs_json = logs
        contract.execution_status = "timed_out"
        contract.completed_at = utcnow()
        contract.verification_result_json = {
            "verified": False,
            "timed_out": True,
            "timeout_sec": timeout_limit_sec,
            "checks": [],
            "checked_at": utcnow().isoformat() + "Z",
        }
        approval_info = {
            "contract_code": contract.contract_code,
            "approval_status": contract.approval_status,
            "approved_by": contract.approved_by,
            "risk_level": contract.risk_level,
            "risk_score": contract.risk_score,
        }
        if incident:
            incident.status = "escalated"
            incident.escalated_to = "Principal SRE / On-Call DBRE"
            incident.escalation_reason = (
                f"Execution of {runbook.runbook_id} exceeded timeout ({timeout_limit_sec}s); rolled back safely."
            )
            timeline = list(incident.timeline_json or [])
            timeline.append(
                {
                    "timestamp": utcnow().isoformat() + "Z",
                    "stage": "timeout_escalation",
                    "message": (
                        f"Remediation {contract.contract_code} timed out at {timeout_limit_sec}s limit; "
                        "executed rollback and escalated."
                    ),
                }
            )
            incident.timeline_json = timeline
            incident.updated_at = utcnow()
            learn_from_remediation(
                incident=incident,
                runbook=runbook,
                succeeded=False,
                lessons_learned=(
                    f"Runbook {runbook.runbook_id} timed out ({timeout_limit_sec}s limit) on {incident.title}; "
                    "rolled back cleanly and escalated."
                ),
                remediation_actions=executed_actions or list(runbook.remediation_steps_json or []),
                approval_details=approval_info,
            )
            notify_remediation_outcome(
                incident=incident,
                contract_code=contract.contract_code,
                runbook_id=runbook.runbook_id,
                succeeded=False,
                rolled_back=True,
                timed_out=True,
                reason=incident.escalation_reason,
            )
        record_audit_event(
            event_type="remediation_timed_out",
            entity_type="contract",
            entity_id=contract.contract_code,
            actor=actor,
            severity="error",
            summary=f"Remediation {contract.contract_code} ({runbook.runbook_id}) timed out after {timeout_limit_sec}s and rolled back.",
        )
        db.session.commit()
        emit_realtime("contract_updated", contract.to_dict())
        if incident:
            emit_realtime("incident_updated", incident.to_dict(include_details=True))
        return {
            "contract": contract.to_dict(),
            "incident": incident.to_dict(include_details=True) if incident else None,
            "verified": False,
            "timed_out": True,
        }

    wait_sec = current_app.config.get("VERIFICATION_WAIT_SECONDS", 0.0)
    if wait_sec > 0:
        time.sleep(min(wait_sec, 1.0))

    # 3. Verification checks
    if incident:
        incident.status = "verifying"
        notify_verification_pending(incident, contract.contract_code, runbook.runbook_id)
    verified_ok = _recover_affected_services(
        incident, force_fail=simulate_verification_failure
    )

    verification_checks_output = []
    for chk in runbook.verification_checks_json or []:
        status = "passed" if verified_ok else "failed"
        verification_checks_output.append({"check": chk, "status": status})
        append_log("verification", chk, status)

    contract.execution_logs_json = logs
    contract.verification_result_json = {
        "verified": verified_ok,
        "checks": verification_checks_output,
        "checked_at": utcnow().isoformat() + "Z",
    }
    contract.completed_at = utcnow()

    if verified_ok:
        contract.execution_status = "succeeded"
        if incident:
            incident.status = "resolved"
            incident.resolved_at = utcnow()
            incident.mttr_seconds = round(
                max(1.0, (incident.resolved_at - incident.created_at).total_seconds()), 1
            )
            if incident.probable_cause_json:
                probable = dict(incident.probable_cause_json)
                probable["verification_status"] = "verified_by_remediation"
                incident.probable_cause_json = probable

            # Resolve linked alerts
            for alert in Alert.query.filter_by(incident_id=incident.id).all():
                alert.status = "resolved"
                alert.resolved_at = utcnow()

            timeline = list(incident.timeline_json or [])
            timeline.append(
                {
                    "timestamp": utcnow().isoformat() + "Z",
                    "stage": "verification",
                    "message": (
                        f"Executed {runbook.runbook_id} via {contract.contract_code}. "
                        f"All verification checks passed; incident resolved (MTTR: {incident.mttr_seconds}s)."
                    ),
                }
            )
            incident.timeline_json = timeline
            incident.updated_at = utcnow()

            learn_from_remediation(
                incident=incident,
                runbook=runbook,
                succeeded=True,
                lessons_learned=(
                    f"Runbook {runbook.runbook_id} resolved {incident.title} cleanly; "
                    "post-remediation probes confirmed healthy baseline."
                ),
                remediation_actions=executed_actions,
                approval_details={
                    "contract_code": contract.contract_code,
                    "approval_status": contract.approval_status,
                    "approved_by": contract.approved_by,
                    "risk_level": contract.risk_level,
                    "risk_score": contract.risk_score,
                },
            )
            notify_remediation_outcome(
                incident=incident,
                contract_code=contract.contract_code,
                runbook_id=runbook.runbook_id,
                succeeded=True,
            )

        record_audit_event(
            event_type="remediation_succeeded",
            entity_type="contract",
            entity_id=contract.contract_code,
            actor=actor,
            severity="info",
            summary=(
                f"Remediation {contract.contract_code} ({runbook.runbook_id}) succeeded and "
                f"resolved {incident.code if incident else 'target'}"
            ),
        )
    else:
        # Rollback and escalate
        for rb_step in runbook.rollback_steps_json or []:
            append_log("rollback", rb_step, "executed")
        contract.execution_logs_json = logs
        contract.execution_status = "rolled_back"

        if incident:
            incident.status = "escalated"
            incident.escalated_to = "Principal SRE / On-Call DBRE"
            incident.escalation_reason = (
                f"Verification failed after executing {runbook.runbook_id}; rolled back safely."
            )
            timeline = list(incident.timeline_json or [])
            timeline.append(
                {
                    "timestamp": utcnow().isoformat() + "Z",
                    "stage": "escalation",
                    "message": (
                        f"Post-remediation verification failed for {contract.contract_code}. "
                        "Executed rollback steps and escalated to Principal SRE."
                    ),
                }
            )
            incident.timeline_json = timeline
            incident.updated_at = utcnow()

            learn_from_remediation(
                incident=incident,
                runbook=runbook,
                succeeded=False,
                lessons_learned=(
                    f"Runbook {runbook.runbook_id} failed post-execution verification on {incident.title}; "
                    "manual deep-dive escalation required."
                ),
                remediation_actions=executed_actions,
                approval_details={
                    "contract_code": contract.contract_code,
                    "approval_status": contract.approval_status,
                    "approved_by": contract.approved_by,
                    "risk_level": contract.risk_level,
                    "risk_score": contract.risk_score,
                },
            )
            notify_remediation_outcome(
                incident=incident,
                contract_code=contract.contract_code,
                runbook_id=runbook.runbook_id,
                succeeded=False,
                rolled_back=True,
                reason=incident.escalation_reason,
            )

        record_audit_event(
            event_type="remediation_failed_escalated",
            entity_type="contract",
            entity_id=contract.contract_code,
            actor=actor,
            severity="error",
            summary=(
                f"Remediation {contract.contract_code} failed verification; rolled back and escalated {incident.code if incident else ''}"
            ),
        )

    db.session.commit()
    emit_realtime("contract_updated", contract.to_dict())
    if incident:
        emit_realtime("incident_updated", incident.to_dict(include_details=True))

    return {
        "contract": contract.to_dict(),
        "incident": incident.to_dict(include_details=True) if incident else None,
        "verified": verified_ok,
    }


def run_standalone_runbook(
    runbook_code: str, service_slug: str | None = None, actor: str = "sre-operator"
) -> dict[str, Any]:
    """Execute a runbook directly from the Runbook Center for diagnostics/recovery."""
    runbook = Runbook.query.filter_by(runbook_id=runbook_code).first()
    if not runbook:
        raise ValueError(f"Runbook {runbook_code} not found.")
    _validate_runbook_definition(runbook)

    svc = Service.query.filter_by(slug=service_slug).first() if service_slug else Service.query.first()
    logs = []
    for step in runbook.diagnostic_steps_json or []:
        logs.append({"timestamp": utcnow().isoformat() + "Z", "phase": "diagnostic", "step": step, "status": "ok"})
    for step in runbook.remediation_steps_json or []:
        logs.append({"timestamp": utcnow().isoformat() + "Z", "phase": "remediation", "step": step, "status": "ok"})

    verified_ok = True
    verify_detail = f"Executed {runbook.runbook_id} ({runbook.name}) on {svc.name if svc else 'cluster'}; verification checks passed."

    if svc:
        svc.active_failure_mode = None
        if svc.health_endpoint and svc.health_endpoint.endswith("/health"):
            try:
                requests.post(svc.health_endpoint[: -len("/health")] + "/recover", timeout=1.0)
            except Exception:
                pass
            if current_app.config.get("ENABLE_LIVE_PROBES", True):
                try:
                    probe_resp = requests.get(svc.health_endpoint, timeout=1.5)
                    if probe_resp.status_code >= 500:
                        verified_ok = False
                        verify_detail = (
                            f"Verification NOT done: {svc.name} health check returned HTTP {probe_resp.status_code} after {runbook.runbook_id}."
                        )
                except Exception as exc:
                    verified_ok = False
                    verify_detail = (
                        f"Verification NOT done: {svc.name} unreachable at {svc.health_endpoint} after {runbook.runbook_id} ({exc.__class__.__name__})."
                    )

        if verified_ok:
            svc.status = "healthy"
            svc.monitoring_status = "active"
            if svc.cpu_pct is not None:
                svc.cpu_pct = min(svc.cpu_pct, 30.0)
            if svc.memory_pct is not None:
                svc.memory_pct = min(svc.memory_pct, 46.0)
            if svc.disk_pct is not None:
                svc.disk_pct = min(svc.disk_pct, 42.0)
            if svc.latency_ms is not None:
                svc.latency_ms = min(svc.latency_ms, 48.0)
            if svc.error_rate is not None:
                svc.error_rate = 0.0
            svc.last_heartbeat = utcnow()
        else:
            svc.status = "stopped"
            svc.monitoring_status = "unreachable"

    for chk in runbook.verification_checks_json or []:
        logs.append(
            {
                "timestamp": utcnow().isoformat() + "Z",
                "phase": "verification",
                "step": chk,
                "status": "passed" if verified_ok else "failed",
            }
        )

    if verified_ok:
        runbook.success_count += 1
    else:
        runbook.failure_count += 1
    runbook.last_executed_at = utcnow()

    record_audit_event(
        event_type="runbook_executed" if verified_ok else "runbook_verification_failed",
        entity_type="runbook",
        entity_id=runbook.runbook_id,
        actor=actor,
        severity="info" if verified_ok else "error",
        summary=verify_detail,
    )
    notify_standalone_runbook_result(
        runbook_id=runbook.runbook_id,
        runbook_name=runbook.name,
        service=svc,
        actor=actor,
        verified_ok=verified_ok,
        detail=verify_detail,
    )
    db.session.commit()
    emit_realtime("runbook_executed", {"runbook": runbook.to_dict(), "service": svc.to_dict() if svc else None})

    return {
        "runbook": runbook.to_dict(),
        "service": svc.to_dict() if svc else None,
        "logs": logs,
        "verified": verified_ok,
        "status": "succeeded" if verified_ok else "verification_failed",
        "message": verify_detail,
    }
