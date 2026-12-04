"""Dashboard overview, real-time metrics, and live event feed endpoints."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta

from flask import Blueprint, jsonify, request

from ..models import Alert, AuditEvent, Incident, MetricSample, Service, utcnow
from ..services.anomaly_detector import detect_metric_anomalies
from ..services.system_metrics import (
    get_application_metrics,
    get_container_metrics,
    get_host_metrics,
)

dashboard_bp = Blueprint("dashboard", __name__, url_prefix="/api")


@dashboard_bp.get("/dashboard/overview")
def get_overview():
    services = Service.query.order_by(Service.id.asc()).all()
    incidents = Incident.query.order_by(Incident.created_at.desc()).all()
    alerts = Alert.query.order_by(Alert.last_seen_at.desc()).all()

    total_services = len(services)
    healthy_services = sum(1 for s in services if s.status == "healthy")
    unhealthy_services = total_services - healthy_services

    active_incidents = [i for i in incidents if i.status != "resolved"]
    critical_incidents = [i for i in active_incidents if i.severity == "P1"]
    resolved_incidents = [i for i in incidents if i.status == "resolved"]

    mttr_values = [i.mttr_seconds for i in resolved_incidents if i.mttr_seconds is not None]
    avg_mttr = round(sum(mttr_values) / len(mttr_values), 1) if mttr_values else 0.0

    alert_volume = sum(a.duplicate_count for a in alerts)

    host_metrics = get_host_metrics()
    app_metrics = get_application_metrics()
    container_metrics = get_container_metrics()

    # Honest averages across only services that actually reported numeric metrics
    lat_vals = [s.response_time_ms or s.latency_ms for s in services if (s.response_time_ms is not None or s.latency_ms is not None)]
    err_vals = [s.error_rate for s in services if s.error_rate is not None]

    avg_latency = round(sum(lat_vals) / len(lat_vals), 1) if lat_vals else app_metrics.get("avg_response_time_ms")
    avg_error_rate = round(sum(err_vals) / len(err_vals), 2) if err_vals else app_metrics.get("error_rate_pct")

    if total_services > 0:
        health_score = round(
            max(
                0.0,
                (healthy_services / total_services) * 100.0
                - len(critical_incidents) * 7.5
                - max(0, len(active_incidents) - len(critical_incidents)) * 3.0,
            ),
            1,
        )
    else:
        health_score = 0.0

    sev_counts = {"P1": 0, "P2": 0, "P3": 0, "P4": 0}
    for inc in incidents:
        sev_counts[inc.severity] = sev_counts.get(inc.severity, 0) + 1
    severity_distribution = [
        {"severity": k, "count": v} for k, v in sev_counts.items()
    ]

    samples = (
        MetricSample.query.filter(MetricSample.timestamp >= utcnow() - timedelta(hours=2))
        .order_by(MetricSample.timestamp.asc())
        .all()
    )
    buckets: dict[str, list[MetricSample]] = defaultdict(list)
    for smp in samples:
        key = smp.timestamp.strftime("%H:%M")
        buckets[key].append(smp)

    metric_series = []
    for label, group in list(buckets.items())[-20:]:
        cpus = [x.cpu_pct for x in group if x.cpu_pct is not None]
        mems = [x.memory_pct for x in group if x.memory_pct is not None]
        lats = [x.latency_ms for x in group if x.latency_ms is not None]
        errs = [x.error_rate for x in group if x.error_rate is not None]
        metric_series.append(
            {
                "time": label,
                "cpu_pct": round(sum(cpus) / len(cpus), 1) if cpus else None,
                "memory_pct": round(sum(mems) / len(mems), 1) if mems else None,
                "latency_ms": round(sum(lats) / len(lats), 1) if lats else None,
                "error_rate": round(sum(errs) / len(errs), 2) if errs else None,
            }
        )

    trend_buckets: dict[str, dict[str, int]] = defaultdict(
        lambda: {"opened": 0, "resolved": 0}
    )
    for inc in incidents:
        bucket = inc.created_at.strftime("%m-%d %H:00")
        trend_buckets[bucket]["opened"] += 1
        if inc.status == "resolved":
            trend_buckets[bucket]["resolved"] += 1

    incident_trend = [
        {"period": k, "opened": v["opened"], "resolved": v["resolved"]}
        for k, v in sorted(trend_buckets.items())
    ]

    events = AuditEvent.query.order_by(AuditEvent.timestamp.desc()).limit(25).all()

    return jsonify(
        {
            "kpis": {
                "total_services": total_services,
                "healthy_services": healthy_services,
                "unhealthy_services": unhealthy_services,
                "active_incidents": len(active_incidents),
                "critical_incidents": len(critical_incidents),
                "resolved_incidents": len(resolved_incidents),
                "mttr_seconds": avg_mttr,
                "alert_volume": alert_volume,
                "system_health_pct": health_score,
                # Genuine host-level psutil measurements
                "cpu_pct": host_metrics["cpu_pct"],
                "memory_pct": host_metrics["memory_pct"],
                "memory_available_mb": host_metrics["memory_available_mb"],
                "memory_total_mb": host_metrics["memory_total_mb"],
                "disk_pct": host_metrics["disk_pct"],
                "disk_available_gb": host_metrics["disk_available_gb"],
                "net_bytes_sent_mb": host_metrics["net_bytes_sent_mb"],
                "net_bytes_recv_mb": host_metrics["net_bytes_recv_mb"],
                # Genuine probed service / Flask application measurements
                "api_response_time_ms": avg_latency,
                "error_rate_pct": avg_error_rate,
            },
            "host_metrics": host_metrics,
            "application_metrics": app_metrics,
            "container_metrics": container_metrics,
            "severity_distribution": severity_distribution,
            "metric_series": metric_series,
            "incident_trend": incident_trend,
            "services": [s.to_dict() for s in services],
            "recent_incidents": [i.to_dict() for i in incidents[:8]],
            "live_events": [e.to_dict() for e in events],
        }
    )


@dashboard_bp.get("/dashboard/events")
def get_live_events():
    limit = min(100, int(request.args.get("limit", 30)))
    events = AuditEvent.query.order_by(AuditEvent.timestamp.desc()).limit(limit).all()
    return jsonify({"events": [e.to_dict() for e in events]})


@dashboard_bp.get("/telemetry/anomalies")
def get_telemetry_anomalies():
    """Return statistical anomalies & threshold breaches over service telemetry."""
    return jsonify(detect_metric_anomalies())
