"""Alert ingestion, validation, deduplication, resolution, and topology correlation."""

from __future__ import annotations

import hashlib
from datetime import timedelta
from typing import Any

from flask import current_app

from ..extensions import db, emit_realtime
from ..models import Alert, Incident, Service, ServiceDependency, utcnow
from .audit import record_audit_event
from .notification_service import (
    associate_user_with_incident,
    notify_alert_event,
    notify_incident_resolved,
)

SEVERITY_RANK = {"P1": 1, "P2": 2, "P3": 3, "P4": 4}
_WEBHOOK_STATS = {"received_count": 0, "last_received_at": None, "last_status": "never"}


def get_webhook_stats() -> dict[str, Any]:
    """Return runtime statistics for Alertmanager webhook receiver."""
    return dict(_WEBHOOK_STATS)


def normalize_severity(raw: str | None) -> str:
    """Normalize Prometheus/Alertmanager or generic severities to P1-P4."""
    if not raw:
        return "P2"
    val = str(raw).strip().upper()
    if val in {"P1", "CRITICAL", "PAGE", "SEV1"}:
        return "P1"
    if val in {"P2", "HIGH", "ERROR", "SEV2"}:
        return "P2"
    if val in {"P3", "MEDIUM", "WARNING", "WARN", "SEV3"}:
        return "P3"
    if val in {"P4", "LOW", "INFO", "SEV4"}:
        return "P4"
    return "P2"


def get_downstream_service_ids(root_service_id: int) -> set[int]:
    """Return IDs of services that directly or transitively depend on root_service_id."""
    visited: set[int] = set()
    frontier = [root_service_id]
    while frontier:
        current = frontier.pop(0)
        dependents = ServiceDependency.query.filter_by(target_service_id=current).all()
        for dep in dependents:
            if dep.source_service_id not in visited:
                visited.add(dep.source_service_id)
                frontier.append(dep.source_service_id)
    return visited


def get_upstream_service_ids(service_id: int) -> set[int]:
    """Return IDs of upstream dependencies that service_id calls."""
    visited: set[int] = set()
    frontier = [service_id]
    while frontier:
        current = frontier.pop(0)
        deps = ServiceDependency.query.filter_by(source_service_id=current).all()
        for dep in deps:
            if dep.target_service_id not in visited:
                visited.add(dep.target_service_id)
                frontier.append(dep.target_service_id)
    return visited


def _build_fingerprint(service_slug: str, alert_type: str, title: str) -> str:
    raw = f"{service_slug}:{alert_type}:{title.lower().strip()}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def _next_incident_code() -> str:
    count = Incident.query.count() + 1
    code = f"INC-2026-{count:03d}"
    while Incident.query.filter_by(code=code).first() is not None:
        count += 1
        code = f"INC-2026-{count:03d}"
    return code


def resolve_alert_by_fingerprint(
    fingerprint: str, actor: str = "Alertmanager", note: str = "Alert resolved upstream"
) -> dict[str, Any]:
    """Resolve active alerts matching fingerprint and close incident if all alerts are resolved."""
    now = utcnow()
    active_alerts = (
        Alert.query.filter_by(fingerprint=fingerprint)
        .filter(Alert.status.in_(["firing", "correlated", "acknowledged"]))
        .all()
    )
    if not active_alerts:
        return {"resolved_alerts": 0, "incident_resolved": False}

    affected_incident_ids: set[int] = set()
    for alert in active_alerts:
        alert.status = "resolved"
        alert.resolved_at = now
        alert.last_seen_at = now
        if alert.incident_id:
            affected_incident_ids.add(alert.incident_id)
        emit_realtime("alert_updated", alert.to_dict())

    incident_resolved = False
    for inc_id in affected_incident_ids:
        inc = db.session.get(Incident, inc_id)
        if not inc or inc.status == "resolved":
            continue
        remaining_open = Alert.query.filter(
            Alert.incident_id == inc_id,
            Alert.status.in_(["firing", "correlated", "acknowledged"]),
        ).count()
        if remaining_open == 0:
            inc.status = "resolved"
            inc.resolved_at = now
            inc.mttr_seconds = round(max(1.0, (now - inc.created_at).total_seconds()), 1)
            timeline = list(inc.timeline_json or [])
            timeline.append(
                {
                    "timestamp": now.isoformat() + "Z",
                    "stage": "verification",
                    "message": f"{note}; all correlated alerts resolved (MTTR: {inc.mttr_seconds}s).",
                }
            )
            inc.timeline_json = timeline
            inc.updated_at = now
            incident_resolved = True
            notify_incident_resolved(inc, note=note)
            emit_realtime("incident_updated", inc.to_dict(include_details=True))

    record_audit_event(
        event_type="alert_resolved",
        entity_type="alert",
        entity_id=fingerprint,
        actor=actor,
        severity="info",
        summary=f"Resolved {len(active_alerts)} alert(s) for fingerprint {fingerprint}",
        details={"incident_resolved": incident_resolved},
    )
    db.session.commit()
    return {
        "resolved_alerts": len(active_alerts),
        "incident_resolved": incident_resolved,
    }


def acknowledge_alert(alert_id: int, actor: str = "sre-oncall") -> dict[str, Any]:
    """Acknowledge a firing or correlated alert."""
    alert = db.session.get(Alert, alert_id)
    if not alert:
        raise ValueError(f"Alert {alert_id} not found.")
    if alert.status == "resolved":
        return alert.to_dict()

    alert.status = "acknowledged"
    alert.acknowledged_by = actor
    alert.acknowledged_at = utcnow()
    record_audit_event(
        event_type="alert_acknowledged",
        entity_type="alert",
        entity_id=alert.id,
        actor=actor,
        summary=f"{actor} acknowledged alert '{alert.title}'",
    )
    db.session.commit()
    emit_realtime("alert_updated", alert.to_dict())
    return alert.to_dict()


def ingest_alert(payload: dict[str, Any], auto_correlate: bool = True) -> dict[str, Any]:
    """Ingest a single alert, deduplicate if firing, or resolve if status=='resolved'."""
    if not isinstance(payload, dict):
        raise ValueError("Alert payload must be a JSON object.")

    service_slug = (
        payload.get("service_slug")
        or payload.get("service")
        or (payload.get("labels") or {}).get("service")
        or (payload.get("labels") or {}).get("job")
    )
    if not service_slug:
        raise ValueError("Alert payload missing service_slug / service label.")

    service = Service.query.filter_by(slug=service_slug).first()
    if not service:
        service = Service.query.filter(Service.name.ilike(f"%{service_slug}%")).first()
    if not service:
        service = Service.query.first()
    if not service:
        raise ValueError("No monitored services registered in SENTINEL-X.")

    severity = normalize_severity(
        payload.get("severity") or (payload.get("labels") or {}).get("severity")
    )
    alert_type = (
        payload.get("alert_type")
        or (payload.get("labels") or {}).get("alert_type")
        or "service_unavailable"
    )
    title = (
        payload.get("title")
        or (payload.get("labels") or {}).get("alertname")
        or f"{service.name}: {alert_type.replace('_', ' ').title()}"
    )
    description = (
        payload.get("description")
        or (payload.get("annotations") or {}).get("description")
        or (payload.get("annotations") or {}).get("summary")
        or f"Automated alert triggered for {service.name} ({alert_type})."
    )
    source = payload.get("source") or "Prometheus"
    fingerprint = payload.get("fingerprint") or _build_fingerprint(
        service.slug, alert_type, title
    )

    if str(payload.get("status", "")).lower() == "resolved":
        res = resolve_alert_by_fingerprint(
            fingerprint,
            actor=source,
            note=f"Resolved notification received from {source} for {title}",
        )
        return {"resolved": True, "fingerprint": fingerprint, **res}

    now = utcnow()
    # Idempotent deduplication inside transaction
    existing_alert = (
        Alert.query.filter_by(fingerprint=fingerprint)
        .filter(Alert.status.in_(["firing", "correlated", "acknowledged"]))
        .order_by(Alert.last_seen_at.desc())
        .first()
    )

    if existing_alert:
        existing_alert.duplicate_count += 1
        existing_alert.last_seen_at = now
        existing_alert.raw_payload_json = payload
        record_audit_event(
            event_type="alert_deduplicated",
            entity_type="alert",
            entity_id=existing_alert.id,
            summary=(
                f"Deduplicated repeat alert '{existing_alert.title}' "
                f"(occurrences: {existing_alert.duplicate_count})"
            ),
            severity="info",
            details={
                "fingerprint": fingerprint,
                "duplicate_count": existing_alert.duplicate_count,
            },
        )
        db.session.commit()
        emit_realtime("alert_updated", existing_alert.to_dict())
        return {
            "alert": existing_alert.to_dict(),
            "deduplicated": True,
            "incident_id": existing_alert.incident_id,
        }

    alert = Alert(
        fingerprint=fingerprint,
        source=source,
        service_id=service.id,
        severity=severity,
        title=title,
        description=description,
        alert_type=alert_type,
        status="firing",
        duplicate_count=1,
        is_simulated=bool(payload.get("is_simulated", source == "Simulator")),
        raw_payload_json=payload,
        first_seen_at=now,
        last_seen_at=now,
    )
    db.session.add(alert)
    db.session.flush()

    incident: Incident | None = None
    is_new_incident = False
    is_recurrence = False
    material_change = False
    if auto_correlate:
        prior_open_ids = {
            i.id
            for i in Incident.query.filter(Incident.status.in_(["open", "investigating"])).all()
        }
        prior_sev_map = {
            i.id: i.severity
            for i in Incident.query.filter(Incident.id.in_(prior_open_ids)).all()
        } if prior_open_ids else {}
        incident = correlate_alert_to_incident(alert)
        is_new_incident = incident.id not in prior_open_ids
        if not is_new_incident:
            old_sev = prior_sev_map.get(incident.id, incident.severity)
            material_change = SEVERITY_RANK.get(incident.severity, 4) < SEVERITY_RANK.get(old_sev, 4)

        if is_new_incident:
            # Detect whether this same fingerprint/fault occurred on a previously resolved incident
            prior_resolved_alert = (
                Alert.query.filter(
                    Alert.fingerprint == fingerprint,
                    Alert.id != alert.id,
                    Alert.status == "resolved",
                )
                .order_by(Alert.resolved_at.desc())
                .first()
            )
            if prior_resolved_alert:
                is_recurrence = True

        # Associate reporting user or affected users if provided in payload
        reporter = payload.get("reported_by")
        if reporter:
            associate_user_with_incident(
                incident.id, str(reporter), relationship_type="reporter", reported_summary=description
            )
        for u in payload.get("affected_users") or []:
            associate_user_with_incident(incident.id, str(u), relationship_type="affected_user")

        notify_alert_event(
            incident=incident,
            service=service,
            alert_type=alert_type,
            severity=incident.severity,
            description=description,
            is_new_incident=is_new_incident,
            is_recurrence=is_recurrence,
            material_change=material_change,
        )

    record_audit_event(
        event_type="alert_ingested",
        entity_type="alert",
        entity_id=alert.id,
        summary=f"Ingested {severity} alert from {source}: {title}",
        severity="warning" if severity in {"P1", "P2"} else "info",
        details={
            "service": service.slug,
            "incident_id": incident.id if incident else None,
            "fingerprint": fingerprint,
        },
    )
    db.session.commit()
    emit_realtime("alert_created", alert.to_dict())
    if incident:
        emit_realtime("incident_updated", incident.to_dict())

    return {
        "alert": alert.to_dict(),
        "deduplicated": False,
        "incident": incident.to_dict() if incident else None,
        "incident_id": incident.id if incident else None,
    }


def correlate_alert_to_incident(alert: Alert) -> Incident:
    """Group related alerts within the correlation window using service topology."""
    window_sec = current_app.config.get("CORRELATION_WINDOW_SECONDS", 300)
    cutoff = utcnow() - timedelta(seconds=window_sec)

    active_incidents = (
        Incident.query.filter(
            Incident.status.in_(["open", "investigating"]),
            Incident.created_at >= cutoff,
        )
        .order_by(Incident.created_at.desc())
        .all()
    )

    alert_upstream = get_upstream_service_ids(alert.service_id)
    alert_downstream = get_downstream_service_ids(alert.service_id)
    related_service_ids = {alert.service_id} | alert_upstream | alert_downstream

    matched_incident: Incident | None = None
    for inc in active_incidents:
        inc_service_ids = set()
        if inc.primary_service_id:
            inc_service_ids.add(inc.primary_service_id)
        for a in inc.alerts:
            inc_service_ids.add(a.service_id)
        if inc_service_ids & related_service_ids:
            matched_incident = inc
            break

    now = utcnow()
    if matched_incident:
        alert.incident_id = matched_incident.id
        alert.status = "correlated"
        affected = set(matched_incident.affected_services_json or [])
        if alert.service:
            affected.add(alert.service.slug)
        matched_incident.affected_services_json = sorted(affected)

        if alert.is_simulated:
            matched_incident.is_simulated = True

        # Escalate severity if new alert is more severe
        if SEVERITY_RANK.get(alert.severity, 4) < SEVERITY_RANK.get(
            matched_incident.severity, 4
        ):
            matched_incident.severity = alert.severity

        reason_detail = (
            f"Grouped with {matched_incident.code} via service topology "
            f"({alert.service.slug if alert.service else 'unknown'}) within {window_sec}s correlation window."
        )
        matched_incident.correlation_explanation = reason_detail

        if (
            matched_incident.primary_service_id
            and alert.service_id in get_upstream_service_ids(matched_incident.primary_service_id)
        ):
            matched_incident.primary_service_id = alert.service_id
            matched_incident.title = (
                f"Cascading Degradation Originating at {alert.service.name}: "
                f"{alert.alert_type.replace('_', ' ').title()}"
            )

        timeline = list(matched_incident.timeline_json or [])
        timeline.append(
            {
                "timestamp": now.isoformat() + "Z",
                "stage": "correlation",
                "message": (
                    f"Correlated {alert.severity} alert from {alert.service.name}: {alert.title}"
                ),
            }
        )
        matched_incident.timeline_json = timeline
        matched_incident.updated_at = now
        return matched_incident

    code = _next_incident_code()
    service_slug = alert.service.slug if alert.service else "unknown"
    incident = Incident(
        code=code,
        title=alert.title,
        description=alert.description,
        severity=alert.severity,
        status="open",
        is_simulated=alert.is_simulated,
        primary_service_id=alert.service_id,
        affected_services_json=[service_slug],
        correlation_explanation=(
            f"Opened from {alert.source} alert on {service_slug} (fingerprint {alert.fingerprint}); "
            f"subsequent related alerts within {window_sec}s will group here."
        ),
        detected_at=now,
        timeline_json=[
            {
                "timestamp": now.isoformat() + "Z",
                "stage": "detection",
                "message": f"Incident created from {alert.source} alert: {alert.title}",
            }
        ],
    )
    db.session.add(incident)
    db.session.flush()

    alert.incident_id = incident.id
    alert.status = "correlated"
    return incident


def ingest_alertmanager_webhook(webhook_payload: dict[str, Any]) -> list[dict[str, Any]]:
    """Validate and parse Prometheus Alertmanager v4 webhook payload (firing & resolved)."""
    if not isinstance(webhook_payload, dict):
        raise ValueError("Invalid webhook payload: expected JSON object.")

    _WEBHOOK_STATS["received_count"] += 1
    _WEBHOOK_STATS["last_received_at"] = utcnow().isoformat() + "Z"

    alerts_data = webhook_payload.get("alerts")
    if alerts_data is not None:
        if not isinstance(alerts_data, list) or len(alerts_data) == 0:
            raise ValueError("Invalid Alertmanager payload: 'alerts' must be a non-empty list.")
        results = []
        for item in alerts_data:
            if not isinstance(item, dict) or not isinstance(item.get("labels"), dict):
                raise ValueError("Invalid Alertmanager alert item: missing 'labels'.")
            labels = item.get("labels", {})
            annotations = item.get("annotations", {})
            item_status = item.get("status") or webhook_payload.get("status") or "firing"
            service_slug = labels.get("service") or labels.get("job")
            if not service_slug:
                raise ValueError("Alertmanager alert missing 'labels.service' or 'labels.job'.")
            results.append(
                ingest_alert(
                    {
                        "source": "Alertmanager",
                        "status": item_status,
                        "service_slug": service_slug,
                        "severity": labels.get("severity", "P2"),
                        "alert_type": labels.get("alert_type", "service_unavailable"),
                        "title": labels.get("alertname", "Alertmanager Alert"),
                        "description": annotations.get("description")
                        or annotations.get("summary")
                        or "Alert fired by Prometheus Alertmanager",
                        "fingerprint": item.get("fingerprint"),
                        "labels": labels,
                        "annotations": annotations,
                    }
                )
            )
        _WEBHOOK_STATS["last_status"] = "ok"
        return results

    # Fallback single-alert JSON (must include service/service_slug)
    res = ingest_alert(webhook_payload)
    _WEBHOOK_STATS["last_status"] = "ok"
    return [res]
