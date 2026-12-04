"""Event-driven, role-based notification engine with strict routing, deduplication, and delivery tracking."""

from __future__ import annotations

import logging
import smtplib
from datetime import timedelta
from email.message import EmailMessage
from typing import Any

from flask import current_app

from ..extensions import db, emit_realtime
from ..models import (
    AppUser,
    DeveloperAssignment,
    Incident,
    IncidentUserAssociation,
    LogEntry,
    Notification,
    NotificationPreference,
    Service,
    utcnow,
)

logger = logging.getLogger("sentinel_x.notifications")

SEVERITY_RANK = {"P1": 1, "P2": 2, "P3": 3, "P4": 4}

PRIORITY_BY_SEVERITY = {
    "P1": "critical",
    "P2": "high",
    "P3": "medium",
    "P4": "low",
}

USER_EVENT_MESSAGES: dict[str, tuple[str, str]] = {
    "issue_reported": (
        "Issue Received",
        "Your issue has been successfully registered. Our technical team will investigate it.",
    ),
    "issue_detected": (
        "Issue Detected & Registered",
        "Your affected service issue has been detected and registered for triage.",
    ),
    "investigation_started": (
        "Investigation Started",
        "Our technical team is currently investigating your reported issue.",
    ),
    "root_cause_identified": (
        "Root Cause Identified",
        "Our technical team has identified the cause of your reported issue and is preparing remediation.",
    ),
    "remediation_started": (
        "Resolution in Progress",
        "Your reported issue is currently being resolved. Our technical team is working on it.",
    ),
    "verification_pending": (
        "Verification Not Completed Yet",
        "Remediation steps are awaiting or running recovery verification checks; verification has not completed yet.",
    ),
    "issue_resolved": (
        "Verification Done — Issue Resolved",
        "Your issue has been successfully resolved. The affected service has passed its recovery health checks.",
    ),
    "resolution_failed": (
        "Verification Failed (Not Done) — Resolution Failed",
        "We encountered a problem while resolving your issue and recovery verification failed. Our technical team is investigating further.",
    ),
    "additional_investigation_required": (
        "Additional Investigation Required",
        "Your issue requires additional technical investigation before safe closure. Our team is actively reviewing it.",
    ),
    "issue_reoccurred": (
        "Issue Reoccurred",
        "A previously resolved issue affecting your service has reoccurred. Our technical team has been notified immediately.",
    ),
}


def get_or_create_preferences(username: str) -> NotificationPreference:
    """Return or initialize notification preferences for a user."""
    pref = NotificationPreference.query.filter_by(username=username).first()
    if not pref:
        user = AppUser.query.filter_by(username=username).first()
        pref = NotificationPreference(
            username=username,
            email_address=user.email if user else None,
        )
        db.session.add(pref)
        db.session.flush()
    return pref


def associate_user_with_incident(
    incident_id: int,
    username: str,
    relationship_type: str = "reporter",
    reported_summary: str | None = None,
) -> IncidentUserAssociation:
    """Link an end-user / customer to an incident so they receive role-safe progress updates."""
    existing = IncidentUserAssociation.query.filter_by(
        incident_id=incident_id, username=username
    ).first()
    if existing:
        if reported_summary and not existing.reported_summary:
            existing.reported_summary = reported_summary
        return existing

    assoc = IncidentUserAssociation(
        incident_id=incident_id,
        username=username,
        relationship_type=relationship_type,
        reported_summary=reported_summary,
    )
    db.session.add(assoc)
    db.session.flush()
    return assoc


def _try_send_email(
    recipient_email: str | None, subject: str, body: str
) -> str:
    """Attempt real SMTP delivery if configured; return honest channel state."""
    smtp_host = current_app.config.get("SMTP_HOST", "")
    if not smtp_host or not recipient_email:
        return "not_configured"
    try:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = current_app.config.get("SMTP_FROM", "alerts@it-triage.local")
        msg["To"] = recipient_email
        msg.set_content(body)
        port = int(current_app.config.get("SMTP_PORT", 587))
        with smtplib.SMTP(smtp_host, port, timeout=3.0) as server:
            user = current_app.config.get("SMTP_USER", "")
            password = current_app.config.get("SMTP_PASSWORD", "")
            if user and password:
                server.starttls()
                server.login(user, password)
            server.send_message(msg)
        return "sent"
    except Exception as exc:
        logger.warning("SMTP email delivery failed: %s", exc)
        return "failed"


def _preference_allows(pref: NotificationPreference, event_type: str, severity: str) -> bool:
    """Evaluate user severity and lifecycle stage preferences."""
    if not pref.in_app_enabled:
        return False
    sev_rank = SEVERITY_RANK.get(severity, 3)
    min_rank = SEVERITY_RANK.get(pref.min_severity or "P4", 4)
    if sev_rank > min_rank:
        return False
    if event_type in {"investigation_started", "root_cause_identified"} and not pref.notify_on_investigation:
        return False
    if event_type in {"remediation_started", "remediation_required", "remediation_failed", "remediation_rolled_back"} and not pref.notify_on_remediation:
        return False
    if event_type in {"issue_resolved", "remediation_succeeded"} and not pref.notify_on_resolution:
        return False
    return True


def _upsert_notification(
    *,
    recipient_username: str,
    recipient_role: str,
    event_type: str,
    category: str,
    title: str,
    message: str,
    severity: str = "P2",
    priority: str | None = None,
    incident: Incident | None = None,
    service_slug: str | None = None,
    technical_details: dict[str, Any] | None = None,
    dedup_key: str | None = None,
    dedup_window_minutes: int = 15,
) -> Notification | None:
    """Create or deduplicate a notification, enforce redaction, and emit real-time update."""
    pref = get_or_create_preferences(recipient_username)
    if not _preference_allows(pref, event_type, severity):
        return None

    # Enforce strict data boundary: users NEVER receive stack traces, internal logs, or secrets
    safe_tech = {} if recipient_role == "user" else (technical_details or {})
    inc_code = incident.code if incident else None
    inc_status = incident.status if incident else None
    svc = service_slug or (incident.primary_service.slug if incident and incident.primary_service else None)
    eff_priority = priority or PRIORITY_BY_SEVERITY.get(severity, "medium")

    key = dedup_key or f"{recipient_username}:{recipient_role}:{event_type}:{inc_code or svc or 'global'}:{severity}"
    now = utcnow()
    cutoff = now - timedelta(minutes=dedup_window_minutes)

    existing = (
        Notification.query.filter_by(dedup_key=key, is_read=False)
        .filter(Notification.updated_at >= cutoff)
        .order_by(Notification.updated_at.desc())
        .first()
    )
    if existing:
        existing.occurrence_count += 1
        existing.updated_at = now
        existing.incident_status = inc_status
        existing.message = message
        if safe_tech:
            existing.technical_details_json = safe_tech
        db.session.flush()
        emit_realtime("notification_updated", existing.to_dict())
        return existing

    email_status = (
        _try_send_email(pref.email_address, f"[IT Triage] {title}", message)
        if pref.email_enabled
        else "disabled"
    )
    channels = {
        "in_app": "delivered",
        "browser_push": "enabled_client_opt_in" if pref.browser_push_enabled else "disabled",
        "email": email_status,
    }

    notif = Notification(
        recipient_username=recipient_username,
        recipient_role=recipient_role,
        incident_id=incident.id if incident else None,
        incident_code=inc_code,
        incident_status=inc_status,
        service_slug=svc,
        event_type=event_type,
        category=category,
        priority=eff_priority,
        severity=severity,
        title=title,
        message=message,
        technical_details_json=safe_tech,
        dedup_key=key,
        occurrence_count=1,
        is_read=False,
        delivery_status="delivered",
        delivery_channels_json=channels,
        created_at=now,
        updated_at=now,
    )
    db.session.add(notif)
    db.session.flush()
    emit_realtime("notification_created", notif.to_dict())
    return notif


def _get_assigned_developers(incident: Incident | None, service: Service | None) -> list[AppUser]:
    """Resolve strictly assigned developers/engineers for the affected service(s)."""
    svc_ids: set[int] = set()
    if service:
        svc_ids.add(service.id)
    if incident:
        if incident.primary_service_id:
            svc_ids.add(incident.primary_service_id)
        for slug in incident.affected_services_json or []:
            found = Service.query.filter_by(slug=slug).first()
            if found:
                svc_ids.add(found.id)

    if not svc_ids:
        return []

    assignments = DeveloperAssignment.query.filter(
        DeveloperAssignment.service_id.in_(svc_ids)
    ).all()
    usernames = sorted({a.username for a in assignments})
    if usernames:
        return AppUser.query.filter(
            AppUser.username.in_(usernames), AppUser.is_active.is_(True)
        ).all()

    # Fallback only if the service has no explicit developer assignment configured
    return AppUser.query.filter(
        AppUser.role == "sre", AppUser.is_active.is_(True)
    ).all()


def _get_admins() -> list[AppUser]:
    return AppUser.query.filter(AppUser.role == "admin", AppUser.is_active.is_(True)).all()


def _build_technical_details(
    incident: Incident | None,
    service: Service | None,
    error_description: str,
    severity: str,
    recommended_steps: list[str] | None = None,
) -> dict[str, Any]:
    """Assemble factual technical payload strictly from observed DB telemetry/logs."""
    svc = service or (incident.primary_service if incident else None)
    logs: list[str] = []
    if svc:
        recent_logs = (
            LogEntry.query.filter_by(service_id=svc.id)
            .order_by(LogEntry.timestamp.desc())
            .limit(4)
            .all()
        )
        logs = [f"[{l.level}/{l.source}] {l.message}" for l in recent_logs]

    affected = (
        list(incident.affected_services_json or [])
        if incident and incident.affected_services_json
        else ([svc.slug] if svc else [])
    )
    rca_findings = None
    if incident and incident.root_cause_summary:
        rca_findings = incident.root_cause_summary

    steps = recommended_steps or (
        list(incident.recommended_steps_json or []) if incident else []
    )
    return {
        "service_name": svc.name if svc else "Cluster Infrastructure",
        "service_slug": svc.slug if svc else None,
        "error_description": error_description,
        "severity": severity,
        "incident_id": incident.id if incident else None,
        "incident_code": incident.code if incident else None,
        "detection_timestamp": (
            (incident.detected_at or incident.created_at).isoformat() + "Z"
            if incident
            else utcnow().isoformat() + "Z"
        ),
        "affected_services": affected,
        "relevant_logs": logs,
        "root_cause_findings": rca_findings,
        "recommended_investigation_steps": steps,
        "incident_link": f"/incidents/{incident.id}" if incident else None,
    }


def _notify_associated_users(incident: Incident, event_key: str) -> list[Notification]:
    """Notify only users explicitly associated with this incident using plain, safe wording."""
    associations = IncidentUserAssociation.query.filter_by(incident_id=incident.id).all()
    if not associations:
        return []

    base_title, base_msg = USER_EVENT_MESSAGES.get(
        event_key,
        ("Incident Update", "Your reported issue status has been updated."),
    )
    message = (
        f"{base_msg} Incident ID: {incident.code}. Current status: {incident.status.upper()}."
    )
    created: list[Notification] = []
    for assoc in associations:
        notif = _upsert_notification(
            recipient_username=assoc.username,
            recipient_role="user",
            event_type=event_key,
            category="user_issue_updates",
            title=f"{base_title} ({incident.code})",
            message=message,
            severity=incident.severity,
            incident=incident,
            technical_details={},
            dedup_key=f"{assoc.username}:user:{event_key}:{incident.code}:{incident.status}:{incident.severity}",
        )
        if notif:
            created.append(notif)
    return created


def _notify_admins(
    *,
    event_type: str,
    title: str,
    message: str,
    severity: str = "P1",
    incident: Incident | None = None,
    service: Service | None = None,
    technical_details: dict[str, Any] | None = None,
    dedup_suffix: str = "",
) -> list[Notification]:
    admins = _get_admins()
    if not admins:
        return []
    created: list[Notification] = []
    for admin in admins:
        key = f"{admin.username}:admin:{event_type}:{incident.code if incident else (service.slug if service else 'sys')}:{severity}{dedup_suffix}"
        notif = _upsert_notification(
            recipient_username=admin.username,
            recipient_role="admin",
            event_type=event_type,
            category="admin_critical_alerts",
            title=title,
            message=message,
            severity=severity,
            incident=incident,
            service_slug=service.slug if service else None,
            technical_details=technical_details or {},
            dedup_key=key,
        )
        if notif:
            created.append(notif)
    return created


def _format_developer_alert_copy(
    service: Service, alert_type: str, severity: str, incident: Incident, description: str
) -> tuple[str, str]:
    """Build actionable, factual developer alert message matching service & fault type."""
    code = incident.code
    if alert_type == "database_connection_failure" or service.service_type == "database":
        return (
            f"CRITICAL: {service.name} Connectivity Failure ({code})",
            f"CRITICAL: {service.name} connectivity failure detected. Dependent services may be affected. Incident ID: {code}. Detail: {description}",
        )
    if alert_type == "service_unavailable" and severity == "P1":
        return (
            f"CRITICAL: {service.name} Down / Unreachable ({code})",
            f"CRITICAL: {service.name} is DOWN. Health check failed. Incident ID: {code}. Detail: {description}",
        )
    if alert_type == "high_cpu":
        cpu_str = f"{round(service.cpu_pct, 1)}%" if service.cpu_pct is not None else "threshold exceeded"
        return (
            f"WARNING: High CPU on {service.name} ({code})",
            f"WARNING: {service.name} CPU utilization has exceeded its configured threshold ({cpu_str}). Incident ID: {code}.",
        )
    if alert_type == "high_memory":
        mem_str = f"{round(service.memory_pct, 1)}%" if service.memory_pct is not None else "abnormal"
        return (
            f"WARNING: Memory Issue on {service.name} ({code})",
            f"WARNING: Memory consumption is abnormal in {service.name} ({mem_str}). Incident ID: {code}.",
        )
    if alert_type == "error_spike":
        err_str = f"{round(service.error_rate, 1)}%" if service.error_rate is not None else "elevated 5xx"
        return (
            f"ERROR: 5xx Application Error Spike in {service.name} ({code})",
            f"ERROR: Repeated HTTP 5xx responses detected in {service.name} ({err_str}). Incident ID: {code}.",
        )
    prefix = "CRITICAL" if severity == "P1" else ("WARNING" if severity in {"P2", "P3"} else "INFO")
    return (
        f"{prefix}: {service.name} — {alert_type.replace('_', ' ').title()} ({code})",
        f"{prefix}: {service.name} reported {alert_type} ({description}). Incident ID: {code}.",
    )


def notify_alert_event(
    *,
    incident: Incident,
    service: Service,
    alert_type: str,
    severity: str,
    description: str,
    is_new_incident: bool = True,
    is_recurrence: bool = False,
    material_change: bool = False,
) -> None:
    """Route notifications when a new fault, recurrence, or material incident escalation occurs."""
    # Notify associated end users when meaningful state changes occur
    if is_recurrence:
        _notify_associated_users(incident, "issue_reoccurred")
    elif is_new_incident:
        _notify_associated_users(incident, "issue_detected")

    # Notify assigned developers if new fault, recurrence, or material severity/topology change
    if is_new_incident or is_recurrence or material_change:
        devs = _get_assigned_developers(incident, service)
        title, msg = _format_developer_alert_copy(
            service, alert_type, severity, incident, description
        )
        tech = _build_technical_details(incident, service, description, severity)
        for dev in devs:
            _upsert_notification(
                recipient_username=dev.username,
                recipient_role="developer",
                event_type="technical_alert",
                category="developer_technical_alerts",
                title=title,
                message=msg,
                severity=severity,
                incident=incident,
                service_slug=service.slug,
                technical_details=tech,
                dedup_key=f"{dev.username}:developer:technical_alert:{incident.code}:{service.slug}:{alert_type}:{severity}",
            )

    # Admin routing rules: P1 infra, DB failures, multi-service outage, or repeated incidents
    tech_admin = _build_technical_details(incident, service, description, severity)
    if severity == "P1" or alert_type == "database_connection_failure" or service.service_type == "database":
        _notify_admins(
            event_type="admin_critical_infra",
            title=f"Critical Incident: {incident.code} on {service.name}",
            message=(
                f"{severity} infrastructure alert on {service.name}: {description} "
                f"(Incident {incident.code}, status: {incident.status})."
            ),
            severity=severity,
            incident=incident,
            service=service,
            technical_details=tech_admin,
        )

    unhealthy_count = Service.query.filter(
        Service.status.in_(["stopped", "unhealthy", "critical"])
    ).count()
    if unhealthy_count >= 2:
        _notify_admins(
            event_type="multi_service_outage",
            title=f"Multiple Services Unavailable ({unhealthy_count} Services Impacted)",
            message=f"{unhealthy_count} monitored services are currently stopped, unhealthy, or critical. Review Incident {incident.code}.",
            severity="P1",
            incident=incident,
            service=service,
            technical_details=tech_admin,
        )

    open_recent_count = Incident.query.filter(
        Incident.status.in_(["open", "investigating", "escalated"])
    ).count()
    if open_recent_count >= 3:
        _notify_admins(
            event_type="repeated_incidents",
            title=f"High Active Incident Volume ({open_recent_count} Open/Active Incidents)",
            message=f"{open_recent_count} active unresolved incidents require command oversight (latest: {incident.code}).",
            severity="P2",
            incident=incident,
            service=service,
            technical_details=tech_admin,
        )


def notify_user_issue_reported(incident: Incident, username: str) -> None:
    """Explicit confirmation when an end-user submits an issue report."""
    assoc = associate_user_with_incident(incident.id, username, relationship_type="reporter")
    _ = assoc
    _notify_associated_users(incident, "issue_reported")


def notify_investigation_started(incident: Incident) -> None:
    """Notify associated users when automated or engineer investigation starts."""
    _notify_associated_users(incident, "investigation_started")


def notify_investigation_completed(
    incident: Incident, rca_result: dict[str, Any]
) -> None:
    """Notify user and assigned developer about RCA outcome (or inconclusive escalation)."""
    inconclusive = bool(rca_result.get("inconclusive", False))
    probable = rca_result.get("probable_cause") or {}
    steps = rca_result.get("recommended_investigation_steps") or []
    svc = incident.primary_service

    if inconclusive:
        _notify_associated_users(incident, "additional_investigation_required")
        tech = _build_technical_details(
            incident,
            svc,
            probable.get("mechanism") or "Insufficient evidence to isolate root cause.",
            incident.severity,
            recommended_steps=steps,
        )
        for dev in _get_assigned_developers(incident, svc):
            _upsert_notification(
                recipient_username=dev.username,
                recipient_role="developer",
                event_type="additional_investigation_required",
                category="developer_required_actions",
                title=f"Action Required: Inconclusive RCA on {incident.code}",
                message=(
                    f"Action required: Incident {incident.code} requires additional technical investigation; "
                    "telemetry was inconclusive."
                ),
                severity=incident.severity,
                incident=incident,
                technical_details=tech,
            )
    else:
        _notify_associated_users(incident, "root_cause_identified")
        cause_title = probable.get("title") or incident.root_cause_summary or "Probable cause identified"
        tech = _build_technical_details(
            incident,
            svc,
            probable.get("mechanism") or cause_title,
            incident.severity,
            recommended_steps=steps,
        )
        for dev in _get_assigned_developers(incident, svc):
            _upsert_notification(
                recipient_username=dev.username,
                recipient_role="developer",
                event_type="root_cause_identified",
                category="developer_rca_findings",
                title=f"RCA Completed for {incident.code}",
                message=f"RCA completed: {cause_title}. Incident ID: {incident.code}.",
                severity=incident.severity,
                incident=incident,
                technical_details=tech,
            )


def notify_remediation_proposed(incident: Incident, contract_code: str, risk_level: str, requires_approval: bool) -> None:
    """Notify developer (and admin for high risk) when remediation requires action/approval."""
    svc = incident.primary_service
    tech = _build_technical_details(
        incident,
        svc,
        f"Remediation Contract {contract_code} ({risk_level.upper()} risk)",
        incident.severity,
    )
    if requires_approval:
        _notify_associated_users(incident, "verification_pending")
        for dev in _get_assigned_developers(incident, svc):
            _upsert_notification(
                recipient_username=dev.username,
                recipient_role="developer",
                event_type="remediation_required",
                category="developer_required_actions",
                title=f"Action Required (Verification Not Done): Approve {contract_code} for {incident.code}",
                message=(
                    f"Action required: Incident {incident.code} verification is NOT done yet — "
                    f"contract {contract_code} awaits technical approval (risk: {risk_level.upper()})."
                ),
                severity=incident.severity,
                incident=incident,
                technical_details=tech,
            )
        if risk_level in {"high", "critical"} or incident.severity == "P1":
            _notify_admins(
                event_type="remediation_approval_required",
                title=f"High-Risk Remediation Pending Approval: {contract_code}",
                message=f"Contract {contract_code} for {incident.code} requires admin/SRE approval.",
                severity=incident.severity,
                incident=incident,
                service=svc,
                technical_details=tech,
            )


def notify_remediation_started(incident: Incident, contract_code: str, runbook_id: str) -> None:
    """Notify user and developer when remediation execution starts."""
    _notify_associated_users(incident, "remediation_started")
    svc = incident.primary_service
    tech = _build_technical_details(
        incident, svc, f"Executing {runbook_id} via {contract_code}", incident.severity
    )
    for dev in _get_assigned_developers(incident, svc):
        _upsert_notification(
            recipient_username=dev.username,
            recipient_role="developer",
            event_type="remediation_started",
            category="developer_assigned_incidents",
            title=f"Remediation Started: {runbook_id} on {incident.code}",
            message=f"Executing {runbook_id} via {contract_code} on {incident.code}.",
            severity=incident.severity,
            incident=incident,
            technical_details=tech,
        )


def notify_verification_pending(incident: Incident, contract_code: str, runbook_id: str) -> None:
    """Explicitly notify user & assigned developers while recovery verification is running / not done yet."""
    _notify_associated_users(incident, "verification_pending")
    svc = incident.primary_service
    tech = _build_technical_details(
        incident,
        svc,
        f"Running verification checks for {runbook_id} ({contract_code}) — verification not yet completed.",
        incident.severity,
    )
    for dev in _get_assigned_developers(incident, svc):
        _upsert_notification(
            recipient_username=dev.username,
            recipient_role="developer",
            event_type="verification_pending",
            category="developer_assigned_incidents",
            title=f"Verification In Progress (Not Done Yet): {incident.code}",
            message=(
                f"Executing recovery verification checks for {runbook_id} ({contract_code}) on {incident.code}. "
                "Incident remains open until verification passes."
            ),
            severity=incident.severity,
            incident=incident,
            technical_details=tech,
        )


def notify_remediation_outcome(
    *,
    incident: Incident,
    contract_code: str,
    runbook_id: str,
    succeeded: bool,
    rolled_back: bool = False,
    timed_out: bool = False,
    reason: str = "",
) -> None:
    """Notify user, developer, and admins after remediation verification / rollback."""
    svc = incident.primary_service
    if succeeded:
        _notify_associated_users(incident, "issue_resolved")
        tech = _build_technical_details(
            incident, svc, f"Verification passed using {runbook_id}", incident.severity
        )
        for dev in _get_assigned_developers(incident, svc):
            _upsert_notification(
                recipient_username=dev.username,
                recipient_role="developer",
                event_type="remediation_succeeded",
                category="developer_assigned_incidents",
                title=f"Verification Done — Incident Resolved: {incident.code} ({runbook_id})",
                message=(
                    f"Verification PASSED and completed for {incident.code} after {runbook_id} ({contract_code}). "
                    f"MTTR: {incident.mttr_seconds or 0}s."
                ),
                severity="P4",
                priority="low",
                incident=incident,
                technical_details=tech,
            )
        if incident.severity in {"P1", "P2"}:
            _notify_admins(
                event_type="verification_completed",
                title=f"Verification Done — {incident.code} Resolved",
                message=(
                    f"Remediation verification PASSED for {incident.code} ({runbook_id} / {contract_code}); "
                    f"affected services healthy (MTTR: {incident.mttr_seconds or 0}s)."
                ),
                severity="P4",
                incident=incident,
                service=svc,
                technical_details=tech,
            )
    else:
        _notify_associated_users(incident, "resolution_failed")
        detail = reason or f"Verification failed (NOT completed) after executing {runbook_id} ({contract_code})."
        tech = _build_technical_details(incident, svc, detail, "P1")
        ev_type = "remediation_rolled_back" if (rolled_back or timed_out) else "remediation_failed"

        for dev in _get_assigned_developers(incident, svc):
            _upsert_notification(
                recipient_username=dev.username,
                recipient_role="developer",
                event_type=ev_type,
                category="developer_required_actions",
                title=f"CRITICAL: Verification Failed (Not Done) & Rolled Back on {incident.code}",
                message=(
                    f"CRITICAL: Verification FAILED for {runbook_id} ({contract_code}) on {incident.code}; "
                    f"changes were rolled back. Escalated to {incident.escalated_to or 'On-Call SRE'}. {detail}"
                ),
                severity="P1",
                incident=incident,
                technical_details=tech,
            )

        _notify_admins(
            event_type=ev_type,
            title=f"Verification Failed (Not Done) & Rollback Alert: {incident.code}",
            message=(
                f"Contract {contract_code} ({runbook_id}) failed recovery verification on {incident.code} "
                f"and triggered rollback + escalation. {detail}"
            ),
            severity="P1",
            incident=incident,
            service=svc,
            technical_details=tech,
        )


def notify_standalone_runbook_result(
    *,
    runbook_id: str,
    runbook_name: str,
    service: Service | None,
    actor: str,
    verified_ok: bool,
    detail: str,
) -> None:
    """Notify assigned developers (and admin on failure) when a standalone runbook runs & verifies."""
    tech = _build_technical_details(
        None, service, detail, "P1" if not verified_ok else "P4"
    )
    devs = _get_assigned_developers(None, service)
    for dev in devs:
        _upsert_notification(
            recipient_username=dev.username,
            recipient_role="developer",
            event_type="runbook_verification_passed" if verified_ok else "runbook_verification_failed",
            category="developer_assigned_incidents" if verified_ok else "developer_required_actions",
            title=(
                f"Verification Done ({runbook_id} on {service.name if service else 'cluster'})"
                if verified_ok
                else f"Verification Not Done / Failed ({runbook_id} on {service.name if service else 'cluster'})"
            ),
            message=detail,
            severity="P4" if verified_ok else "P1",
            priority="low" if verified_ok else "critical",
            service_slug=service.slug if service else None,
            technical_details=tech,
            dedup_key=f"{dev.username}:standalone:{runbook_id}:{service.slug if service else 'cluster'}:{'ok' if verified_ok else 'fail'}",
            dedup_window_minutes=1,
        )
    if not verified_ok:
        _notify_admins(
            event_type="remediation_failed",
            title=f"Runbook Verification Failed: {runbook_id}",
            message=detail,
            severity="P1",
            service=service,
            technical_details=tech,
        )


def notify_incident_resolved(incident: Incident, note: str = "All correlated alerts resolved") -> None:
    """Ensure associated user and developer are notified if incident closes via Alertmanager/HealthProber."""
    _notify_associated_users(incident, "issue_resolved")
    svc = incident.primary_service
    tech = _build_technical_details(incident, svc, note, "P4")
    for dev in _get_assigned_developers(incident, svc):
        _upsert_notification(
            recipient_username=dev.username,
            recipient_role="developer",
            event_type="remediation_succeeded",
            category="developer_assigned_incidents",
            title=f"Service Recovered & Closed: {incident.code}",
            message=f"{incident.code} resolved cleanly ({note}).",
            severity="P4",
            priority="low",
            incident=incident,
            technical_details=tech,
        )


def notify_contract_rejected(incident: Incident, contract_code: str, actor: str, reason: str) -> None:
    """Notify user, developer, and admin when a remediation contract is rejected."""
    _notify_associated_users(incident, "additional_investigation_required")
    svc = incident.primary_service
    tech = _build_technical_details(incident, svc, f"Contract {contract_code} rejected by {actor}: {reason}", incident.severity)
    for dev in _get_assigned_developers(incident, svc):
        _upsert_notification(
            recipient_username=dev.username,
            recipient_role="developer",
            event_type="contract_rejected",
            category="developer_required_actions",
            title=f"Remediation Contract Rejected: {contract_code} ({incident.code})",
            message=f"{actor} rejected {contract_code} on {incident.code}: {reason}. Manual investigation required.",
            severity=incident.severity,
            incident=incident,
            technical_details=tech,
        )
    _notify_admins(
        event_type="remediation_rejected",
        title=f"Remediation Rejected & Escalated: {incident.code}",
        message=f"Contract {contract_code} was rejected by {actor} ({reason}).",
        severity=incident.severity,
        incident=incident,
        service=svc,
        technical_details=tech,
    )


def notify_integration_failure(integration_name: str, detail: str) -> None:
    """Notify administrators honestly when monitoring infrastructure is unreachable."""
    _notify_admins(
        event_type="monitoring_integration_failure",
        title=f"Monitoring Integration Unreachable: {integration_name}",
        message=f"Administrator alert: {integration_name} connectivity failed ({detail}).",
        severity="P2",
        dedup_suffix=f":{integration_name.lower()}",
    )
    db.session.commit()


def notify_security_event(endpoint: str, actor: str, role: str, status_code: int) -> None:
    """Notify administrators when authorization checks reject access (401/403)."""
    _notify_admins(
        event_type="security_event",
        title=f"Security Access Alert (HTTP {status_code} on {endpoint})",
        message=(
            f"Access denied ({status_code}) for actor '{actor}' (role={role}) targeting {endpoint}."
        ),
        severity="P2" if status_code == 403 else "P1",
        dedup_suffix=f":{endpoint}:{status_code}",
    )
    db.session.commit()


def get_notifications_for_actor(
    username: str, role: str, unread_only: bool = False, category: str | None = None, limit: int = 100
) -> dict[str, Any]:
    """Fetch notifications strictly scoped to the requesting user/operator."""
    query = Notification.query.filter_by(recipient_username=username)
    if unread_only:
        query = query.filter(Notification.is_read.is_(False))
    if category and category != "all":
        query = query.filter(Notification.category == category)

    items = query.order_by(Notification.updated_at.desc()).limit(limit).all()
    unread_count = Notification.query.filter_by(
        recipient_username=username, is_read=False
    ).count()

    # Summarize role-specific metadata cleanly
    assigned_services = [
        a.service.slug
        for a in DeveloperAssignment.query.filter_by(username=username).all()
        if a.service
    ]
    associated_incidents = [
        a.incident_id
        for a in IncidentUserAssociation.query.filter_by(username=username).all()
    ]
    return {
        "username": username,
        "role": role,
        "unread_count": unread_count,
        "assigned_services": assigned_services,
        "associated_incident_ids": associated_incidents,
        "notifications": [n.to_dict() for n in items],
    }
