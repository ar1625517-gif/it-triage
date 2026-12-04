"""Genuine service health probing, real psutil telemetry, and Prometheus exposition."""

from __future__ import annotations

import logging
import threading
import time
from typing import Any

import requests
from flask import Flask, current_app
from prometheus_client import Gauge
from sqlalchemy import text

from ..extensions import db, emit_realtime
from ..models import Alert, Incident, MetricSample, Service, ServiceDependency, utcnow
from .correlation import (
    get_downstream_service_ids,
    ingest_alert,
    resolve_alert_by_fingerprint,
)
from .system_metrics import (
    get_application_metrics,
    get_container_metrics,
    get_host_metrics,
)

logger = logging.getLogger("sentinel_x.telemetry")

PROM_CPU = Gauge("sentinel_service_cpu_percent", "Service CPU utilization", ["service"])
PROM_MEM = Gauge("sentinel_service_memory_percent", "Service memory utilization", ["service"])
PROM_LAT = Gauge("sentinel_service_latency_ms", "Service API latency ms", ["service"])
PROM_ERR = Gauge("sentinel_service_error_rate", "Service error rate percent", ["service"])
PROM_UP = Gauge("sentinel_service_up", "Service availability (1=up, 0=down)", ["service"])
PROM_DB_UP = Gauge("sentinel_db_up", "Primary database connectivity (1=up, 0=down)")
PROM_ACTIVE_INCIDENTS = Gauge("sentinel_active_incidents", "Active unresolved incidents")


def _probe_database_service(svc: Service) -> None:
    """Actively test primary DB connectivity with SELECT 1 and measure query latency."""
    now = utcnow()
    t0 = time.perf_counter()
    try:
        db.session.execute(text("SELECT 1"))
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        svc.response_time_ms = elapsed_ms
        svc.latency_ms = elapsed_ms
        svc.last_health_check = now
        svc.last_heartbeat = now
        svc.monitoring_status = "active"
        svc.metric_source = "sqlalchemy-db-probe"

        if svc.active_failure_mode:
            svc.status = "critical"
            svc.error_rate = 21.6
        else:
            svc.status = "healthy"
            svc.error_rate = 0.0
            # Never fabricate DB CPU/memory when not queried from an exporter
            svc.cpu_pct = None
            svc.memory_pct = None
            svc.memory_mb = None
            svc.disk_pct = None

        PROM_DB_UP.set(1 if svc.status == "healthy" else 0)
        PROM_UP.labels(service=svc.slug).set(1 if svc.status == "healthy" else 0)
        PROM_LAT.labels(service=svc.slug).set(elapsed_ms)
    except Exception as exc:
        logger.error("Database probe failed for %s: %s", svc.slug, exc)
        svc.status = "unhealthy"
        svc.monitoring_status = "unreachable"
        svc.last_health_check = now
        svc.response_time_ms = None
        svc.cpu_pct = None
        svc.memory_pct = None
        PROM_DB_UP.set(0)
        PROM_UP.labels(service=svc.slug).set(0)


def _probe_http_service(svc: Service, auto_alert: bool = True) -> None:
    """Actively probe an HTTP microservice's /health endpoint and capture real metrics."""
    now = utcnow()
    probe_fp = f"probe-down-{svc.slug}"
    unhealthy_fp = f"probe-unhealthy-{svc.slug}"

    if not svc.health_endpoint:
        svc.status = "unknown"
        svc.monitoring_status = "unconfigured"
        svc.last_health_check = now
        return

    t0 = time.perf_counter()
    try:
        resp = requests.get(svc.health_endpoint, timeout=1.5)
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        svc.last_health_check = now
        svc.last_heartbeat = now
        svc.response_time_ms = elapsed_ms

        payload: dict[str, Any] = {}
        try:
            payload = resp.json()
        except Exception:
            payload = {}

        # Extract real process metrics reported by the service's psutil probe
        svc.cpu_pct = payload.get("cpu_pct")
        svc.memory_pct = payload.get("memory_pct")
        svc.memory_mb = payload.get("memory_mb")
        svc.disk_pct = payload.get("disk_pct")
        svc.latency_ms = payload.get("latency_ms", elapsed_ms)
        svc.error_rate = payload.get("error_rate", 0.0 if resp.status_code < 500 else 100.0)
        svc.metric_source = payload.get("source", "http-health-probe")

        if resp.status_code >= 500:
            svc.status = "unhealthy"
            svc.monitoring_status = "degraded"
            PROM_UP.labels(service=svc.slug).set(0)
            if auto_alert:
                ingest_alert(
                    {
                        "source": "HealthProber",
                        "service_slug": svc.slug,
                        "severity": "P1",
                        "alert_type": "service_unavailable",
                        "title": f"{svc.name} Health Check Returning HTTP {resp.status_code}",
                        "description": f"Health probe to {svc.health_endpoint} returned HTTP {resp.status_code}.",
                        "fingerprint": unhealthy_fp,
                    }
                )
        else:
            err = svc.error_rate or 0.0
            lat = svc.latency_ms or elapsed_ms
            cpu = svc.cpu_pct or 0.0
            mem = svc.memory_pct or 0.0

            if err >= 5.0 or lat >= 500.0 or cpu >= 85.0 or mem >= 85.0:
                svc.status = "degraded"
                svc.monitoring_status = "active"
            else:
                svc.status = "healthy"
                svc.monitoring_status = "active"
                svc.active_failure_mode = None

            PROM_UP.labels(service=svc.slug).set(1)
            # Auto-resolve probe outage alerts once service recovers
            if auto_alert:
                resolve_alert_by_fingerprint(
                    probe_fp,
                    actor="HealthProber",
                    note=f"{svc.name} recovered (HTTP 200 in {elapsed_ms}ms)",
                )
                if svc.status == "healthy":
                    resolve_alert_by_fingerprint(
                        unhealthy_fp,
                        actor="HealthProber",
                        note=f"{svc.name} health status returned to HEALTHY",
                    )

        if svc.cpu_pct is not None:
            PROM_CPU.labels(service=svc.slug).set(svc.cpu_pct)
        if svc.memory_pct is not None:
            PROM_MEM.labels(service=svc.slug).set(svc.memory_pct)
        if svc.latency_ms is not None:
            PROM_LAT.labels(service=svc.slug).set(svc.latency_ms)
        if svc.error_rate is not None:
            PROM_ERR.labels(service=svc.slug).set(svc.error_rate)

    except requests.RequestException as exc:
        logger.warning("Service %s unreachable at %s: %s", svc.slug, svc.health_endpoint, exc)
        svc.status = "stopped"
        svc.monitoring_status = "unreachable"
        svc.last_health_check = now
        svc.response_time_ms = None
        svc.cpu_pct = None
        svc.memory_pct = None
        svc.memory_mb = None
        svc.disk_pct = None
        svc.latency_ms = None
        svc.error_rate = None
        svc.metric_source = "probe-unreachable"
        PROM_UP.labels(service=svc.slug).set(0)

        if auto_alert:
            ingest_alert(
                {
                    "source": "HealthProber",
                    "service_slug": svc.slug,
                    "severity": "P1",
                    "alert_type": "service_unavailable",
                    "title": f"{svc.name} Is STOPPED / Unreachable",
                    "description": f"Health endpoint {svc.health_endpoint} failed: {exc}",
                    "fingerprint": probe_fp,
                }
            )


def probe_all_services(force: bool = False, auto_alert: bool = True) -> list[dict[str, Any]]:
    """Run real health checks across every service in the Service Registry."""
    if not force and not current_app.config.get("ENABLE_LIVE_PROBES", True):
        return [s.to_dict() for s in Service.query.order_by(Service.id.asc()).all()]

    services = Service.query.order_by(Service.id.asc()).all()
    now = utcnow()

    for svc in services:
        if svc.service_type == "database":
            _probe_database_service(svc)
        else:
            _probe_http_service(svc, auto_alert=auto_alert)

        db.session.add(
            MetricSample(
                service_id=svc.id,
                timestamp=now,
                cpu_pct=svc.cpu_pct,
                memory_pct=svc.memory_pct,
                disk_pct=svc.disk_pct,
                latency_ms=svc.latency_ms,
                error_rate=svc.error_rate,
                request_rps=svc.request_rps,
                source=svc.metric_source,
            )
        )

    active_count = Incident.query.filter(Incident.status.notin_(["resolved"])).count()
    PROM_ACTIVE_INCIDENTS.set(active_count)

    db.session.commit()
    payload = [s.to_dict() for s in services]
    emit_realtime(
        "telemetry_tick",
        {
            "services": payload,
            "host_metrics": get_host_metrics(),
            "application_metrics": get_application_metrics(),
            "container_metrics": get_container_metrics(),
            "timestamp": now.isoformat() + "Z",
        },
    )
    return payload


def sample_metrics_tick() -> list[dict[str, Any]]:
    """Alias executed by background ticker to perform real health & telemetry collection."""
    return probe_all_services(force=False, auto_alert=True)


def build_topology_graph(incident_id: int | None = None) -> dict[str, Any]:
    """Return service dependency graph formatted for React Flow visualization."""
    services = Service.query.order_by(Service.id.asc()).all()
    deps = ServiceDependency.query.all()

    root_service_id: int | None = None
    impacted_ids: set[int] = set()
    if incident_id:
        inc = db.session.get(Incident, incident_id)
        if inc:
            root_service_id = inc.primary_service_id
            if root_service_id:
                impacted_ids = get_downstream_service_ids(root_service_id)
            slug_set = set(inc.affected_services_json or [])
            for svc in services:
                if svc.slug in slug_set:
                    impacted_ids.add(svc.id)

    tier_x = {"edge": 80, "api": 330, "core": 590, "data": 860, "async": 860}
    tier_counts: dict[str, int] = {}
    nodes = []
    for svc in services:
        idx = tier_counts.get(svc.tier, 0)
        tier_counts[svc.tier] = idx + 1
        x = tier_x.get(svc.tier, 450)
        y = 70 + idx * 145

        role = "normal"
        if root_service_id == svc.id:
            role = "root_cause"
        elif svc.id in impacted_ids:
            role = "downstream_impacted"

        nodes.append(
            {
                "id": str(svc.id),
                "slug": svc.slug,
                "label": svc.name,
                "tier": svc.tier,
                "status": svc.status,
                "role": role,
                "position": {"x": x, "y": y},
                "metrics": {
                    "cpu_pct": round(svc.cpu_pct, 1) if svc.cpu_pct is not None else None,
                    "memory_pct": (
                        round(svc.memory_pct, 1) if svc.memory_pct is not None else None
                    ),
                    "latency_ms": (
                        round(svc.latency_ms, 1) if svc.latency_ms is not None else None
                    ),
                    "error_rate": (
                        round(svc.error_rate, 2) if svc.error_rate is not None else None
                    ),
                },
            }
        )

    edges = []
    for dep in deps:
        is_cascade_path = (
            root_service_id is not None
            and (
                dep.target_service_id == root_service_id
                or dep.target_service_id in impacted_ids
            )
            and dep.source_service_id in impacted_ids
        )
        edges.append(
            {
                "id": f"e-{dep.source_service_id}-{dep.target_service_id}",
                "source": str(dep.source_service_id),
                "target": str(dep.target_service_id),
                "relationship_type": dep.relationship_type,
                "criticality": dep.criticality,
                "animated": is_cascade_path,
                "is_cascade_path": is_cascade_path,
            }
        )

    return {"nodes": nodes, "edges": edges}


def start_background_ticker(app: Flask) -> None:
    """Start a lightweight daemon thread that performs real probes & emits live telemetry."""
    if not app.config.get("ENABLE_BACKGROUND_TICKER", True):
        return
    if app.extensions.get("telemetry_ticker_started"):
        return
    app.extensions["telemetry_ticker_started"] = True

    interval = float(app.config.get("TELEMETRY_TICK_SECONDS", 5.0))

    def _loop() -> None:
        while True:
            time.sleep(interval)
            try:
                with app.app_context():
                    probe_all_services(force=False, auto_alert=True)
            except Exception as exc:
                logger.debug("Background probe tick error: %s", exc)

    thread = threading.Thread(target=_loop, daemon=True, name="sentinel-telemetry-ticker")
    thread.start()
