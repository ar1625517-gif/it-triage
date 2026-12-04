"""Audit trail logging and real-time event broadcasting."""

from __future__ import annotations

from typing import Any

from ..extensions import db, emit_realtime
from ..models import AuditEvent, utcnow


def record_audit_event(
    *,
    event_type: str,
    entity_type: str,
    entity_id: str | int,
    summary: str,
    actor: str = "sentinel-agent",
    severity: str = "info",
    details: dict[str, Any] | None = None,
    commit: bool = False,
) -> AuditEvent:
    """Persist an immutable audit event and broadcast it to live UI clients."""
    event = AuditEvent(
        event_type=event_type,
        entity_type=entity_type,
        entity_id=str(entity_id),
        actor=actor,
        severity=severity,
        summary=summary,
        details_json=details or {},
        timestamp=utcnow(),
    )
    db.session.add(event)
    if commit:
        db.session.commit()
    else:
        db.session.flush()

    emit_realtime("audit_event", event.to_dict())
    return event
