"""Incident Intelligence, Alert ingestion/correlation, and RCA investigation endpoints."""

from __future__ import annotations

from datetime import timedelta

from flask import Blueprint, jsonify, request

from ..extensions import db, emit_realtime
from ..models import (
    Alert,
    DeploymentEvent,
    Incident,
    LogEntry,
    Service,
    utcnow,
)
from ..services.audit import record_audit_event
from ..services.correlation import (
    acknowledge_alert,
    ingest_alert,
    ingest_alertmanager_webhook,
)
from ..services.investigation_engine import investigate_incident
from ..services.runbook_engine import create_remediation_contract

incidents_bp = Blueprint("incidents", __name__, url_prefix="/api")


@incidents_bp.get("/alerts")
def list_alerts():
    status = request.args.get("status")
    severity = request.args.get("severity")
    service_slug = request.args.get("service")

    query = Alert.query.order_by(Alert.last_seen_at.desc())
    if status and status != "all":
        query = query.filter(Alert.status == status)
    if severity and severity != "all":
        query = query.filter(Alert.severity == severity)
    if service_slug and service_slug != "all":
        svc = Service.query.filter_by(slug=service_slug).first()
        if svc:
            query = query.filter(Alert.service_id == svc.id)

    alerts = query.limit(150).all()
    return jsonify({"alerts": [a.to_dict() for a in alerts]})


@incidents_bp.post("/alerts")
def create_alert():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Invalid JSON alert payload"}), 400
    try:
        result = ingest_alert(payload, auto_correlate=payload.get("auto_correlate", True))
        return jsonify(result), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@incidents_bp.post("/alerts/<int:alert_id>/acknowledge")
def acknowledge_alert_route(alert_id: int):
    payload = request.get_json(silent=True) or {}
    try:
        alert = acknowledge_alert(alert_id, actor=payload.get("actor", "sre-oncall"))
        return jsonify({"alert": alert})
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404


@incidents_bp.post("/alerts/webhook")
def alertmanager_webhook():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Invalid Alertmanager webhook JSON payload"}), 400
    try:
        results = ingest_alertmanager_webhook(payload)
        return jsonify({"processed": len(results), "results": results}), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@incidents_bp.get("/incidents")
def list_incidents():
    severity = request.args.get("severity")
    status = request.args.get("status")
    service_slug = request.args.get("service")
    hours = request.args.get("hours")
    search = (request.args.get("search") or "").strip().lower()

    query = Incident.query.order_by(Incident.created_at.desc())
    if severity and severity != "all":
        query = query.filter(Incident.severity == severity)
    if status and status != "all":
        query = query.filter(Incident.status == status)
    if hours and hours != "all":
        try:
            cutoff = utcnow() - timedelta(hours=int(hours))
            query = query.filter(Incident.created_at >= cutoff)
        except ValueError:
            pass

    incidents = query.all()

    if service_slug and service_slug != "all":
        incidents = [
            inc
            for inc in incidents
            if service_slug in (inc.affected_services_json or [])
            or (inc.primary_service and inc.primary_service.slug == service_slug)
        ]

    if search:
        incidents = [
            inc
            for inc in incidents
            if search in inc.title.lower()
            or search in inc.code.lower()
            or search in (inc.root_cause_summary or "").lower()
        ]

    return jsonify({"incidents": [i.to_dict() for i in incidents]})


@incidents_bp.get("/incidents/<int:incident_id>")
def get_incident_detail(incident_id: int):
    incident = db.session.get(Incident, incident_id)
    if not incident:
        return jsonify({"error": "Incident not found"}), 404

    involved_slugs = set(incident.affected_services_json or [])
    if incident.primary_service:
        involved_slugs.add(incident.primary_service.slug)

    services = Service.query.filter(Service.slug.in_(involved_slugs)).all()
    svc_ids = [s.id for s in services]

    logs = (
        LogEntry.query.filter(LogEntry.service_id.in_(svc_ids))
        .order_by(LogEntry.timestamp.desc())
        .limit(25)
        .all()
        if svc_ids
        else []
    )
    deployments = (
        DeploymentEvent.query.filter(DeploymentEvent.service_id.in_(svc_ids))
        .order_by(DeploymentEvent.timestamp.desc())
        .limit(10)
        .all()
        if svc_ids
        else []
    )

    data = incident.to_dict(include_details=True)
    data["logs"] = [l.to_dict() for l in logs]
    data["deployments"] = [d.to_dict() for d in deployments]
    return jsonify(data)


@incidents_bp.post("/incidents/<int:incident_id>/investigate")
def run_investigation(incident_id: int):
    try:
        result = investigate_incident(incident_id)
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404


@incidents_bp.post("/incidents/<int:incident_id>/remediate")
def propose_remediation(incident_id: int):
    payload = request.get_json(silent=True) or {}
    runbook_code = payload.get("runbook_id")
    auto_exec = payload.get("auto_execute_if_safe", True)
    try:
        result = create_remediation_contract(
            incident_id=incident_id,
            runbook_code=runbook_code,
            actor=payload.get("actor", "sre-operator"),
            auto_execute_if_safe=auto_exec,
        )
        return jsonify(result), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404


@incidents_bp.post("/incidents/<int:incident_id>/escalate")
def escalate_incident(incident_id: int):
    incident = db.session.get(Incident, incident_id)
    if not incident:
        return jsonify({"error": "Incident not found"}), 404

    payload = request.get_json(silent=True) or {}
    target = payload.get("escalated_to", "Principal On-Call SRE")
    reason = payload.get("reason", "Manual escalation requested by operator")

    incident.status = "escalated"
    incident.escalated_to = target
    incident.escalation_reason = reason
    timeline = list(incident.timeline_json or [])
    timeline.append(
        {
            "timestamp": utcnow().isoformat() + "Z",
            "stage": "escalation",
            "message": f"Escalated to {target}: {reason}",
        }
    )
    incident.timeline_json = timeline
    incident.updated_at = utcnow()

    record_audit_event(
        event_type="incident_escalated",
        entity_type="incident",
        entity_id=incident.code,
        actor=payload.get("actor", "sre-operator"),
        severity="warning",
        summary=f"Escalated {incident.code} to {target}",
        details={"reason": reason},
    )
    db.session.commit()
    emit_realtime("incident_updated", incident.to_dict(include_details=True))
    return jsonify({"incident": incident.to_dict(include_details=True)})
