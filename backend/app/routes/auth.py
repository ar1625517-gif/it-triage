"""Operator authentication & RBAC session endpoints."""

from __future__ import annotations

import hmac

from flask import Blueprint, current_app, jsonify, request

from ..extensions import db
from ..models import AppUser, NotificationPreference
from ..services.security import issue_auth_token, resolve_request_actor, sanitize_text

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")

SUPPORTED_LOGIN_ROLES = {"admin", "sre", "developer", "user", "viewer"}


@auth_bp.post("/login")
def login():
    payload = request.get_json(silent=True) or {}
    username = sanitize_text(payload.get("username"), 64)
    password = str(payload.get("password") or "")
    requested_role = sanitize_text(payload.get("role") or "", 16).lower()

    if not username:
        return jsonify({"error": "Username is required"}), 400

    configured_passcode = current_app.config.get("OPERATOR_PASSCODE", "")
    if configured_passcode:
        if not hmac.compare_digest(password, configured_passcode):
            return jsonify({"error": "Invalid operator credentials"}), 401
    elif current_app.config.get("REQUIRE_AUTH", False):
        return jsonify({"error": "OPERATOR_PASSCODE not configured on server"}), 503

    user = AppUser.query.filter_by(username=username).first()
    if user:
        role = requested_role if requested_role in SUPPORTED_LOGIN_ROLES else user.role
        if requested_role in SUPPORTED_LOGIN_ROLES and user.role != role:
            user.role = role
    else:
        role = requested_role if requested_role in SUPPORTED_LOGIN_ROLES else "user"
        user = AppUser(
            username=username,
            display_name=username,
            email=sanitize_text(payload.get("email"), 160) or None,
            role=role,
            team="Customer" if role == "user" else "Engineering",
        )
        db.session.add(user)
        db.session.flush()

    if not NotificationPreference.query.filter_by(username=username).first():
        db.session.add(NotificationPreference(username=username, email_address=user.email))
    db.session.commit()

    token = issue_auth_token(username, role)
    return jsonify({"token": token, "username": username, "role": role, "user": user.to_dict()})


@auth_bp.get("/accounts")
def list_accounts():
    """Return non-secret operator/developer/user directory for role switching & assignments."""
    users = AppUser.query.order_by(AppUser.role.asc(), AppUser.username.asc()).all()
    return jsonify({"accounts": [u.to_dict() for u in users]})


@auth_bp.get("/me")
def whoami():
    actor = resolve_request_actor()
    user = AppUser.query.filter_by(username=actor["username"]).first()
    return jsonify(
        {
            **actor,
            "user": user.to_dict() if user else None,
            "require_auth": bool(current_app.config.get("REQUIRE_AUTH", False)),
        }
    )
