"""Failure scenario simulator that injects cascading telemetry, logs, and alerts."""

from __future__ import annotations

import uuid
from typing import Any

import requests
from flask import current_app

from ..extensions import db, emit_realtime
from ..models import Alert, DeploymentEvent, Incident, LogEntry, Service, utcnow
from .audit import record_audit_event
from .correlation import get_downstream_service_ids, ingest_alert
from .investigation_engine import investigate_incident
from .runbook_engine import create_remediation_contract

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


def trigger_failure_scenario(
    scenario_key: str, auto_pipeline: bool = True
) -> dict[str, Any]:
    """Inject a failure into target + downstream services and run autonomous pipeline."""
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
            metadata_json={"scenario": scenario_key},
        )
    )

    # Propagate realistic downstream degradation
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
                metadata_json={"upstream_dependency": root_svc.slug},
            )
        )

    # Notify target microservice's /simulate endpoint if running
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

    # Ingest root alert and one downstream symptom alert to showcase correlation!
    root_res = ingest_alert(
        {
            "source": "Prometheus",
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
                "source": "OpenTelemetry",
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
            actor="sentinel-autonomous-pipeline",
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


def recover_all_services() -> dict[str, Any]:
    """Reset all services and resolve any open simulated incidents cleanly."""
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
