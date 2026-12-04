"""Role-based notification inbox, history, read status, preferences, and developer assignments APIs."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from ..extensions import db, emit_realtime
from ..models import (
    AppUser,
    DeveloperAssignment,
    Notification,
    Service,
    utcnow,
)
from ..services.notification_service import (
    get_notifications_for_actor,
    get_or_create_preferences,
)
from ..services.security import require_role, resolve_request_actor, sanitize_text

notifications_bp = Blueprint("notifications", __name__, url_prefix="/api/notifications")


def _require_authenticated_actor():
    actor = resolve_request_actor()
    if current_app.config.get("REQUIRE_AUTH", False) and actor["role"] in {"anonymous", "invalid"}:
        return None, (jsonify({"error": "Authentication required"}), 401)
    if actor["role"] == "invalid":
        return None, (jsonify({"error": "Invalid authentication token"}), 401)
    return actor, None


@notifications_bp.get("")
def list_notifications():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    unread_only = request.args.get("unread_only", "false").lower() == "true"
    category = sanitize_text(request.args.get("category") or "all", 64)
    limit = request.args.get("limit", default=100, type=int) or 100
    data = get_notifications_for_actor(
        username=actor["username"],
        role=actor["role"],
        unread_only=unread_only,
        category=category,
        limit=min(limit, 250),
    )
    return jsonify(data)


@notifications_bp.get("/unread-count")
def get_unread_count():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    unread = Notification.query.filter_by(
        recipient_username=actor["username"], is_read=False
    ).count()
    return jsonify({"username": actor["username"], "unread_count": unread})


@notifications_bp.get("/history")
def get_notification_history():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    severity = sanitize_text(request.args.get("severity") or "all", 8)
    category = sanitize_text(request.args.get("category") or "all", 64)
    query = Notification.query.filter_by(recipient_username=actor["username"])
    if severity and severity != "all":
        query = query.filter(Notification.severity == severity)
    if category and category != "all":
        query = query.filter(Notification.category == category)

    items = query.order_by(Notification.created_at.desc()).limit(200).all()
    return jsonify(
        {
            "username": actor["username"],
            "role": actor["role"],
            "history": [n.to_dict() for n in items],
        }
    )


@notifications_bp.post("/<int:notification_id>/read")
def mark_notification_read(notification_id: int):
    actor, err = _require_authenticated_actor()
    if err:
        return err
    notif = db.session.get(Notification, notification_id)
    if not notif:
        return jsonify({"error": "Notification not found"}), 404
    if notif.recipient_username != actor["username"]:
        return jsonify({"error": "Forbidden: cannot access another user's notification"}), 403

    if not notif.is_read:
        notif.is_read = True
        notif.read_at = utcnow()
        db.session.commit()
        emit_realtime("notification_updated", notif.to_dict())

    return jsonify({"notification": notif.to_dict()})


@notifications_bp.post("/read-all")
def mark_all_notifications_read():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    now = utcnow()
    updated = Notification.query.filter_by(
        recipient_username=actor["username"], is_read=False
    ).update({"is_read": True, "read_at": now})
    db.session.commit()
    return jsonify({"username": actor["username"], "marked_read": updated})


@notifications_bp.get("/preferences")
def get_preferences():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    pref = get_or_create_preferences(actor["username"])
    db.session.commit()
    return jsonify(
        {
            "preferences": pref.to_dict(),
            "smtp_configured": bool(current_app.config.get("SMTP_HOST")),
        }
    )


@notifications_bp.put("/preferences")
def update_preferences():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    payload = request.get_json(silent=True) or {}
    pref = get_or_create_preferences(actor["username"])

    for bool_field in (
        "in_app_enabled",
        "browser_push_enabled",
        "email_enabled",
        "notify_on_investigation",
        "notify_on_remediation",
        "notify_on_resolution",
    ):
        if bool_field in payload:
            setattr(pref, bool_field, bool(payload[bool_field]))

    if "email_address" in payload:
        pref.email_address = sanitize_text(payload.get("email_address"), 160) or None

    if "min_severity" in payload:
        sev = sanitize_text(payload.get("min_severity"), 8).upper()
        if sev in {"P1", "P2", "P3", "P4"}:
            pref.min_severity = sev

    db.session.commit()
    return jsonify(
        {
            "preferences": pref.to_dict(),
            "smtp_configured": bool(current_app.config.get("SMTP_HOST")),
        }
    )


@notifications_bp.get("/assignments")
def list_assignments():
    actor, err = _require_authenticated_actor()
    if err:
        return err
    assignments = DeveloperAssignment.query.order_by(DeveloperAssignment.username.asc()).all()
    return jsonify({"assignments": [a.to_dict() for a in assignments]})


@notifications_bp.post("/assignments")
@require_role("admin")
def assign_developer_to_service():
    payload = request.get_json(silent=True) or {}
    username = sanitize_text(payload.get("username"), 64)
    service_slug = sanitize_text(payload.get("service_slug"), 64)
    if not username or not service_slug:
        return jsonify({"error": "username and service_slug are required"}), 400

    user = AppUser.query.filter_by(username=username).first()
    svc = Service.query.filter_by(slug=service_slug).first()
    if not user or not svc:
        return jsonify({"error": "User or service not found"}), 404

    existing = DeveloperAssignment.query.filter_by(
        username=username, service_id=svc.id
    ).first()
    if not existing:
        existing = DeveloperAssignment(
            user_id=user.id,
            username=username,
            service_id=svc.id,
            is_primary=bool(payload.get("is_primary", True)),
            on_call=bool(payload.get("on_call", True)),
        )
        db.session.add(existing)
        db.session.commit()
    return jsonify({"assignment": existing.to_dict()}), 201
