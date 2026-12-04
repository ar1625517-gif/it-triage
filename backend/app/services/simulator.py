"""Isolated Failure Impact Simulator & Live Controlled Fault Injection."""

from __future__ import annotations

import uuid
from typing import Any

import requests
from flask import current_app

from ..extensions import db, emit_realtime
from ..models import (
    Alert,
    DeploymentEvent,
    Incident,
    LogEntry,
    Service,
    ServiceDependency,
    utcnow,
)
from .audit import record_audit_event
from .correlation import get_downstream_service_ids, ingest_alert
from .investigation_engine import investigate_incident
from .runbook_engine import create_remediation_contract

FAILURE_MODES: dict[str, dict[str, Any]] = {
    "service_failure": {
        "label": "Service Failure / Outage",
        "alert_type": "service_unavailable",
        "severity": "P1",
        "runbook_id": "RB-001",
        "metrics": {"latency_ms": 1800.0, "error_rate": 100.0},
        "log_source": "system",
        "log_message": "FATAL: Readiness probe failed with ConnectionRefusedError",
    },
    "database_unavailability": {
        "label": "Database Unavailability",
        "alert_type": "database_connection_failure",
        "severity": "P1",
        "runbook_id": "RB-005",
        "metrics": {"cpu_pct": 88.0, "memory_pct": 81.0, "latency_ms": 1520.0, "error_rate": 26.0},
        "log_source": "db",
        "log_message": "FATAL: remaining connection slots exhausted; pool saturation 98%",
    },
    "high_cpu": {
        "label": "High CPU Utilization",
        "alert_type": "high_cpu",
        "severity": "P2",
        "runbook_id": "RB-002",
        "metrics": {"cpu_pct": 94.5, "latency_ms": 480.0, "error_rate": 3.5},
        "log_source": "system",
        "log_message": "ERROR: Worker thread starvation detected; CPU=94.5%",
    },
    "high_memory": {
        "label": "High Memory Utilization",
        "alert_type": "high_memory",
        "severity": "P2",
        "runbook_id": "RB-003",
        "metrics": {"memory_pct": 93.2, "latency_ms": 840.0, "error_rate": 7.4},
        "log_source": "app",
        "log_message": "ERROR: MemoryWatchdog RSS=93.2% of limit; GC thrashing",
    },
    "high_latency": {
        "label": "High Request Latency",
        "alert_type": "api_latency",
        "severity": "P2",
        "runbook_id": "RB-006",
        "metrics": {"latency_ms": 1150.0, "error_rate": 4.2},
        "log_source": "proxy",
        "log_message": "WARN: P99 request latency reached 1150ms (>500ms SLA)",
    },
    "error_rate_spike": {
        "label": "Increased Error Rate (5xx)",
        "alert_type": "error_spike",
        "severity": "P1",
        "runbook_id": "RB-007",
        "metrics": {"latency_ms": 620.0, "error_rate": 21.4},
        "log_source": "app",
        "log_message": "FATAL: Unhandled KeyError in handler; HTTP 5xx surged to 21.4%",
    },
    "network_failure": {
        "label": "Network Connectivity Failure",
        "alert_type": "service_unavailable",
        "severity": "P1",
        "runbook_id": "RB-001",
        "metrics": {"latency_ms": 2500.0, "error_rate": 48.0},
        "log_source": "proxy",
        "log_message": "ERROR: Upstream TCP dial timeout after 2500ms",
    },
}

SCENARIOS: dict[str, dict[str, Any]] = {
    "db_pool_exhaustion": {
        "name": "PostgreSQL Connection Pool Exhaustion (Cascading)",
        "root_service": "postgres-primary",
        "failure_mode": "database_connection_failure",
        "alert_type": "database_connection_failure",
        "severity": "P1",
        "title": "PostgreSQL Primary Max Connections Saturated (98/100)",
        "description": "pg_stat_activity shows 64 idle-in-transaction locks blocking Payment Service writes.",
        "log_source": "db",
        "log_message": "FATAL: remaining connection slots are reserved for superuser; pool saturation 98%",
        "downstream_log": "ERROR: SQLAlchemy QueuePool limit reached; timeout obtaining DB connection after 5000ms",
        "metrics": {"cpu_pct": 84.0, "memory_pct": 79.0, "latency_ms": 1480.0, "error_rate": 24.5},
    },
    "memory_leak": {
        "name": "Payment Service Heap Memory Leak",
        "root_service": "payment-service",
        "failure_mode": "high_memory",
        "alert_type": "high_memory",
        "severity": "P2",
        "title": "Payment Service Memory Utilization Above 92% Threshold",
        "description": "Unbounded invoice buffer cache causing sustained GC pauses and OOM risk.",
        "log_source": "app",
        "log_message": "ERROR: MemoryWatchdog GC overhead limit approaching; RSS=92.4% of container limit",
        "downstream_log": "ERROR: Upstream Payment Service read timeout after 3000ms during GC pause",
        "metrics": {"cpu_pct": 74.0, "memory_pct": 92.4, "latency_ms": 940.0, "error_rate": 8.4},
    },
    "cpu_saturation": {
        "name": "Auth Service CPU Thrashing",
        "root_service": "auth-service",
        "failure_mode": "high_cpu",
        "alert_type": "high_cpu",
        "severity": "P3",
        "title": "Auth Service CPU Utilization Sustained > 93%",
        "description": "JWT signature worker pool saturated under token refresh burst.",
        "log_source": "system",
        "log_message": "ERROR: Worker thread starvation detected; run-queue depth=42, CPU=93.8%",
        "downstream_log": "WARN: Token introspection latency exceeded 450ms SLA",
        "metrics": {"cpu_pct": 93.8, "memory_pct": 58.0, "latency_ms": 480.0, "error_rate": 4.1},
    },
    "disk_exhaustion": {
        "name": "Order Service Disk Space Exhaustion",
        "root_service": "order-service",
        "failure_mode": "disk_exhaustion",
        "alert_type": "disk_exhaustion",
        "severity": "P3",
        "title": "Order Service Volume /var/log At 94% Capacity",
        "description": "Verbose audit logs filled application disk volume close to ENOSPC.",
        "log_source": "system",
        "log_message": "ERROR: DiskMonitor /var/log usage 94.2% (free 1.1GB); write throttling active",
        "downstream_log": "WARN: Order Service telemetry flush delayed due to disk I/O wait",
        "metrics": {"cpu_pct": 42.0, "memory_pct": 54.0, "disk_pct": 94.2, "latency_ms": 210.0, "error_rate": 2.2},
    },
    "bad_deployment_5xx": {
        "name": "Bad Deployment Causing 5xx Error Spike",
        "root_service": "payment-api",
        "failure_mode": "error_spike",
        "alert_type": "error_spike",
        "severity": "P1",
        "title": "Payment API HTTP 5xx Error Rate Spiked to 19.8%",
        "description": "Unhandled KeyError in v2.5.0-rc1 currency serializer immediately following deployment.",
        "log_source": "app",
        "log_message": "FATAL: Unhandled KeyError('upi_vpa_token') in payment_api.routes.checkout",
        "downstream_log": "ERROR: Gateway received HTTP 502 Bad Gateway from Payment API",
        "metrics": {"cpu_pct": 61.0, "memory_pct": 63.0, "latency_ms": 620.0, "error_rate": 19.8},
        "inject_deployment": True,
    },
    "container_crashloop": {
        "name": "Redis Cache Container CrashLoopBackOff",
        "root_service": "redis-cache",
        "failure_mode": "container_failure",
        "alert_type": "container_failure",
        "severity": "P2",
        "title": "Redis Cache Container Restarting Repeatedly (Exit 137)",
        "description": "Cache container entered CrashLoopBackOff after OOM kill; session lookups degraded.",
        "log_source": "system",
        "log_message": "FATAL: Container redis-cache-7d8f exited with code 137 (SIGKILL); restart #4",
        "downstream_log": "ERROR: Cache connection refused on 10.24.0.14:6379; falling back to DB",
        "metrics": {"cpu_pct": 12.0, "memory_pct": 96.0, "latency_ms": 1150.0, "error_rate": 16.5},
    },
}


def preview_failure_impact(service_slug: str, failure_mode: str) -> dict[str, Any]:
    """Isolated read-only Failure Impact Simulator using the real service dependency graph."""
    svc = Service.query.filter_by(slug=service_slug).first()
    if not svc:
        raise ValueError(f"Service '{service_slug}' not found.")

    mode_spec = FAILURE_MODES.get(failure_mode)
    if not mode_spec:
        raise ValueError(f"Unknown failure mode '{failure_mode}'.")

    # Compute direct (1-hop) vs indirect (2+ hop) dependents via BFS on ServiceDependency
    all_services = {s.id: s for s in Service.query.all()}
    direct_deps = ServiceDependency.query.filter_by(target_service_id=svc.id).all()
    direct_ids = {d.source_service_id for d in direct_deps}

    propagation: list[dict[str, Any]] = []
    for d in direct_deps:
        src = all_services.get(d.source_service_id)
        if src:
            propagation.append(
                {
                    "hop": 1,
                    "from_service": svc.slug,
                    "to_service": src.slug,
                    "to_name": src.name,
                    "relationship": d.relationship_type,
                    "criticality": d.criticality,
                }
            )

    visited = {svc.id} | direct_ids
    frontier = [(sid, 1) for sid in direct_ids]
    indirect_ids: set[int] = set()
    while frontier:
        curr_id, hop = frontier.pop(0)
        next_deps = ServiceDependency.query.filter_by(target_service_id=curr_id).all()
        for nd in next_deps:
            if nd.source_service_id not in visited:
                visited.add(nd.source_service_id)
                indirect_ids.add(nd.source_service_id)
                frontier.append((nd.source_service_id, hop + 1))
                src = all_services.get(nd.source_service_id)
                curr_svc = all_services.get(curr_id)
                if src and curr_svc:
                    propagation.append(
                        {
                            "hop": hop + 1,
                            "from_service": curr_svc.slug,
                            "to_service": src.slug,
                            "to_name": src.name,
                            "relationship": nd.relationship_type,
                            "criticality": nd.criticality,
                        }
                    )

    directly_affected = [all_services[i].to_dict() for i in direct_ids if i in all_services]
    indirectly_affected = [all_services[i].to_dict() for i in indirect_ids if i in all_services]
    total_impacted = 1 + len(directly_affected) + len(indirectly_affected)

    impacted_tiers = {svc.tier} | {d["tier"] for d in directly_affected} | {d["tier"] for d in indirectly_affected}
    if "api-gateway" in {svc.slug} | {d["slug"] for d in directly_affected + indirectly_affected} or total_impacted >= 4:
        customer_impact = "High — End-user checkout and API ingress experience degraded or failing"
        sla_risk = "P1 SLA Breach Risk (<99.0% effective availability)"
    elif total_impacted >= 2 or mode_spec["severity"] == "P1":
        customer_impact = "Moderate — Sub-system workflows degraded; partial request retries expected"
        sla_risk = "Elevated Latency / Error Budget Burn"
    else:
        customer_impact = "Low — Isolated to single component; redundant paths mitigate customer impact"
        sla_risk = "Minimal SLA Exposure"

    business_impact = {
        "blast_radius_count": total_impacted,
        "impacted_tiers": sorted(impacted_tiers),
        "customer_impact": customer_impact,
        "sla_risk": sla_risk,
        "estimated_availability_drop_pct": round(min(99.5, total_impacted * (11.5 if mode_spec["severity"] == "P1" else 4.2)), 1),
    }

    expected_alerts = [
        {
            "service_slug": svc.slug,
            "alert_type": mode_spec["alert_type"],
            "severity": mode_spec["severity"],
            "rule_name": f"Target::{svc.slug}::{mode_spec['alert_type']}",
        }
    ] + [
        {
            "service_slug": d["slug"],
            "alert_type": "downstream_dependency_degraded",
            "severity": "P2" if mode_spec["severity"] == "P1" else "P3",
            "rule_name": f"Cascade::{d['slug']}<-{svc.slug}",
        }
        for d in directly_affected
    ]

    expected_api_failures = [
        f"{d['name']}: HTTP 502/503 upstream timeout calling {svc.name}"
        for d in directly_affected
    ] + [
        f"{d['name']}: Cascading SLA degradation (hop >=2 from {svc.name})"
        for d in indirectly_affected
    ]
    if not expected_api_failures:
        expected_api_failures = [f"{svc.name}: Direct endpoint degradation ({mode_spec['label']})"]

    now = utcnow()
    return {
        "isolated": True,
        "is_simulated": True,
        "selected_service": svc.to_dict(),
        "failure_mode": failure_mode,
        "failure_label": mode_spec["label"],
        "severity": mode_spec["severity"],
        "directly_affected_services": directly_affected,
        "indirectly_affected_services": indirectly_affected,
        "dependency_propagation": propagation,
        "expected_api_failures": expected_api_failures,
        "expected_alerts": expected_alerts,
        "business_impact": business_impact,
        "potential_incidents": [
            {
                "title": f"Simulated {mode_spec['label']} on {svc.name}",
                "severity": mode_spec["severity"],
                "blast_radius_services": total_impacted,
                "recommended_runbook": mode_spec["runbook_id"],
            }
        ],
        "recovery_recommendations": [
            f"Run {mode_spec['runbook_id']} targeting {svc.name}",
            "Verify downstream callers recover below 1.0% error rate before closing",
        ],
        "simulation_event_timeline": [
            {"offset_sec": 0, "timestamp": now.isoformat() + "Z", "event": f"Fault injected on {svc.slug}: {mode_spec['label']}"},
            {"offset_sec": 4, "event": f"{len(directly_affected)} direct caller(s) experience errors/latency"},
            {"offset_sec": 9, "event": f"{len(indirectly_affected)} indirect upstream gateway/caller(s) degraded"},
            {"offset_sec": 15, "event": f"IT Triage correlates alerts and proposes {mode_spec['runbook_id']}"},
        ],
    }


def trigger_custom_simulation(
    service_slug: str,
    failure_mode: str,
    auto_pipeline: bool = False,
) -> dict[str, Any]:
    """Trigger a labeled simulated failure on any registered service."""
    preview = preview_failure_impact(service_slug, failure_mode)
    spec = FAILURE_MODES[failure_mode]
    root_svc = Service.query.filter_by(slug=service_slug).first()

    trace_id = f"sim-{uuid.uuid4().hex[:8]}"
    root_svc.status = "critical" if spec["severity"] == "P1" else "degraded"
    root_svc.active_failure_mode = spec["alert_type"]
    for field, val in spec["metrics"].items():
        setattr(root_svc, field, val)
    root_svc.last_heartbeat = utcnow()

    db.session.add(
        LogEntry(
            service_id=root_svc.id,
            level="FATAL" if spec["severity"] == "P1" else "ERROR",
            source=spec["log_source"],
            message=f"[SIMULATED] {spec['log_message']}",
            trace_id=trace_id,
            metadata_json={"simulated": True, "failure_mode": failure_mode},
        )
    )

    downstream_ids = get_downstream_service_ids(root_svc.id)
    downstream_services = Service.query.filter(Service.id.in_(downstream_ids)).all()
    for d_svc in downstream_services:
        d_svc.status = "degraded"
        d_svc.latency_ms = max(d_svc.latency_ms or 0.0, 520.0)
        d_svc.error_rate = max(d_svc.error_rate or 0.0, 7.5)

    if root_svc.health_endpoint and root_svc.health_endpoint.endswith("/health"):
        try:
            requests.post(
                root_svc.health_endpoint[: -len("/health")] + f"/simulate/{spec['alert_type']}",
                timeout=1.0,
            )
        except Exception:
            pass

    db.session.commit()

    root_res = ingest_alert(
        {
            "source": "Simulator",
            "is_simulated": True,
            "service_slug": root_svc.slug,
            "severity": spec["severity"],
            "alert_type": spec["alert_type"],
            "title": f"[SIMULATED] {root_svc.name}: {spec['label']}",
            "description": spec["log_message"],
        }
    )

    incident_id = root_res["incident_id"]
    if auto_pipeline and incident_id:
        investigate_incident(incident_id)
        create_remediation_contract(
            incident_id=incident_id,
            runbook_code=spec["runbook_id"],
            actor="simulation-pipeline",
            auto_execute_if_safe=True,
        )

    record_audit_event(
        event_type="simulation_executed",
        entity_type="simulation",
        entity_id=f"{service_slug}:{failure_mode}",
        actor="sre-simulator",
        severity="warning",
        summary=f"Executed isolated simulation '{spec['label']}' on {root_svc.name}",
        commit=True,
    )
    emit_realtime("telemetry_tick", {"services": [s.to_dict() for s in Service.query.all()]})

    return {
        **preview,
        "incident_id": incident_id,
    }


def trigger_failure_scenario(
    scenario_key: str, auto_pipeline: bool = True
) -> dict[str, Any]:
    """Inject a predefined scenario into target + downstream services (labeled is_simulated=True)."""
    spec = SCENARIOS.get(scenario_key)
    if not spec:
        raise ValueError(f"Unknown scenario '{scenario_key}'.")

    root_svc = Service.query.filter_by(slug=spec["root_service"]).first()
    if not root_svc:
        raise ValueError(f"Target service '{spec['root_service']}' not found.")

    trace_id = f"tr-{uuid.uuid4().hex[:10]}"
    root_svc.status = "critical" if spec["severity"] == "P1" else "degraded"
    root_svc.active_failure_mode = spec["failure_mode"]
    for field, val in spec["metrics"].items():
        setattr(root_svc, field, val)
    root_svc.last_heartbeat = utcnow()

    if spec.get("inject_deployment"):
        db.session.add(
            DeploymentEvent(
                service_id=root_svc.id,
                version="v2.5.0-rc1",
                deployed_by="ci-cd-bot",
                change_summary="Enabled strict UPI VPA token validation in checkout handler",
                config_diff="UPI_STRICT_TOKEN_CHECK=true (was false)",
                status="succeeded",
            )
        )

    db.session.add(
        LogEntry(
            service_id=root_svc.id,
            level="FATAL" if spec["severity"] == "P1" else "ERROR",
            source=spec["log_source"],
            message=spec["log_message"],
            trace_id=trace_id,
            metadata_json={"scenario": scenario_key, "simulated": True},
        )
    )

    downstream_ids = get_downstream_service_ids(root_svc.id)
    downstream_services = Service.query.filter(Service.id.in_(downstream_ids)).all()
    for d_svc in downstream_services:
        d_svc.status = "degraded"
        d_svc.latency_ms = max(d_svc.latency_ms or 0.0, 520.0)
        d_svc.error_rate = max(d_svc.error_rate or 0.0, 7.5)
        db.session.add(
            LogEntry(
                service_id=d_svc.id,
                level="ERROR",
                source="app",
                message=spec["downstream_log"],
                trace_id=trace_id,
                metadata_json={"upstream_dependency": root_svc.slug, "simulated": True},
            )
        )

    if root_svc.health_endpoint and root_svc.health_endpoint.endswith("/health"):
        sim_target = root_svc.health_endpoint[: -len("/health")] + f"/simulate/{spec['failure_mode']}"
        try:
            requests.post(sim_target, timeout=1.0)
        except Exception:
            pass
    sim_url = current_app.config.get("SIMULATOR_URL", "")
    if sim_url:
        try:
            requests.post(f"{sim_url}/simulate/{spec['failure_mode']}", timeout=1.0)
        except Exception:
            pass

    db.session.commit()

    root_res = ingest_alert(
        {
            "source": "Simulator",
            "is_simulated": True,
            "service_slug": root_svc.slug,
            "severity": spec["severity"],
            "alert_type": spec["alert_type"],
            "title": spec["title"],
            "description": spec["description"],
        }
    )

    if downstream_services:
        first_downstream = downstream_services[0]
        ingest_alert(
            {
                "source": "Simulator",
                "is_simulated": True,
                "service_slug": first_downstream.slug,
                "severity": "P2",
                "alert_type": "api_latency",
                "title": f"{first_downstream.name}: Elevated 5xx & Latency Cascade",
                "description": f"Downstream degradation correlated with upstream {root_svc.name}.",
            }
        )

    incident_id = root_res["incident_id"]
    investigation_out = None
    contract_out = None

    if auto_pipeline and incident_id:
        investigation_out = investigate_incident(incident_id)
        rec_rb = (
            investigation_out["investigation"]["probable_cause"]["recommended_runbook_id"]
        )
        contract_out = create_remediation_contract(
            incident_id=incident_id,
            runbook_code=rec_rb,
            actor="autonomous-pipeline",
            auto_execute_if_safe=True,
        )

    record_audit_event(
        event_type="scenario_triggered",
        entity_type="simulation",
        entity_id=scenario_key,
        actor="sre-simulator",
        severity="warning",
        summary=f"Triggered live scenario '{spec['name']}' (auto_pipeline={auto_pipeline})",
        commit=True,
    )
    emit_realtime("telemetry_tick", {"services": [s.to_dict() for s in Service.query.all()]})

    return {
        "scenario": scenario_key,
        "incident_id": incident_id,
        "investigation": investigation_out,
        "contract": contract_out,
    }


def reset_simulation() -> dict[str, Any]:
    """Reset ONLY simulated faults & simulated incidents, leaving real production incidents intact."""
    now = utcnow()
    for svc in Service.query.all():
        if svc.active_failure_mode:
            svc.active_failure_mode = None
            svc.status = "healthy"
            if svc.health_endpoint and svc.health_endpoint.endswith("/health"):
                try:
                    requests.post(svc.health_endpoint[: -len("/health")] + "/recover", timeout=1.0)
                except Exception:
                    pass
            svc.last_heartbeat = now

    for alert in Alert.query.filter(Alert.is_simulated.is_(True), Alert.status != "resolved").all():
        alert.status = "resolved"
        alert.resolved_at = now

    for inc in Incident.query.filter(Incident.is_simulated.is_(True), Incident.status != "resolved").all():
        inc.status = "resolved"
        inc.resolved_at = now
        inc.mttr_seconds = round(max(1.0, (now - inc.created_at).total_seconds()), 1)

    record_audit_event(
        event_type="simulation_reset",
        entity_type="simulation",
        entity_id="all",
        actor="sre-operator",
        summary="Reset simulated faults while preserving real monitoring incidents",
        commit=True,
    )
    emit_realtime("telemetry_tick", {"services": [s.to_dict() for s in Service.query.all()]})
    return {"status": "simulation_reset"}


def recover_all_services() -> dict[str, Any]:
    """Reset all services and resolve any open incidents cleanly."""
    now = utcnow()
    for svc in Service.query.all():
        svc.status = "healthy"
        svc.active_failure_mode = None
        if svc.health_endpoint and svc.health_endpoint.endswith("/health"):
            try:
                requests.post(svc.health_endpoint[: -len("/health")] + "/recover", timeout=1.0)
            except Exception:
                pass
        svc.last_heartbeat = now

    for alert in Alert.query.filter(Alert.status != "resolved").all():
        alert.status = "resolved"
        alert.resolved_at = now

    for inc in Incident.query.filter(Incident.status != "resolved").all():
        inc.status = "resolved"
        inc.resolved_at = now
        inc.mttr_seconds = round(max(1.0, (now - inc.created_at).total_seconds()), 1)

    sim_url = current_app.config.get("SIMULATOR_URL", "")
    if sim_url:
        try:
            requests.post(f"{sim_url}/recover", timeout=1.0)
        except Exception:
            pass

    record_audit_event(
        event_type="cluster_recovered",
        entity_type="system",
        entity_id="all",
        actor="sre-operator",
        summary="Recovered all services to healthy baseline",
        commit=True,
    )
    emit_realtime("telemetry_tick", {"services": [s.to_dict() for s in Service.query.all()]})
    return {"status": "recovered", "services_healthy": Service.query.count()}
