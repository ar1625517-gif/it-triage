"""Service inventory, live telemetry history, and React Flow topology routes."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from ..extensions import db
from ..models import LogEntry, MetricSample, Service
from ..services.security import require_role
from ..services.telemetry import build_topology_graph, probe_all_services

services_bp = Blueprint("services", __name__, url_prefix="/api/services")


@services_bp.get("")
def list_services():
    services = Service.query.order_by(Service.id.asc()).all()
    return jsonify({"services": [s.to_dict() for s in services]})


@services_bp.post("/probe")
@require_role("admin", "sre", "developer")
def probe_services_now():
    """Actively probe all 7 registered services right now and return live states."""
    probed = probe_all_services(force=True, auto_alert=True)
    return jsonify({"services": probed})


@services_bp.get("/topology")
def get_topology():
    incident_id = request.args.get("incident_id", type=int)
    graph = build_topology_graph(incident_id=incident_id)
    return jsonify(graph)


@services_bp.get("/<int:service_id>/telemetry")
def get_service_telemetry(service_id: int):
    svc = db.session.get(Service, service_id)
    if not svc:
        return jsonify({"error": "Service not found"}), 404

    samples = (
        MetricSample.query.filter_by(service_id=service_id)
        .order_by(MetricSample.timestamp.desc())
        .limit(30)
        .all()
    )
    logs = (
        LogEntry.query.filter_by(service_id=service_id)
        .order_by(LogEntry.timestamp.desc())
        .limit(20)
        .all()
    )
    return jsonify(
        {
            "service": svc.to_dict(),
            "metrics": [m.to_dict() for m in reversed(samples)],
            "logs": [l.to_dict() for l in logs],
        }
    )
