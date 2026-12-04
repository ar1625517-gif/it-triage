"""Operator authentication & RBAC session endpoints."""

from __future__ import annotations

import hmac

from flask import Blueprint, current_app, jsonify, request

from ..services.security import resolve_request_actor, issue_auth_token, sanitize_text

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@auth_bp.post("/login")
def login():
    payload = request.get_json(silent=True) or {}
    username = sanitize_text(payload.get("username"), 64)
    password = str(payload.get("password") or "")
    requested_role = sanitize_text(payload.get("role") or "sre", 16).lower()

    if not username:
        return jsonify({"error": "Username is required"}), 400

    configured_passcode = current_app.config.get("OPERATOR_PASSCODE", "")
    if configured_passcode:
        if not hmac.compare_digest(password, configured_passcode):
            return jsonify({"error": "Invalid operator credentials"}), 401
    elif current_app.config.get("REQUIRE_AUTH", False):
        return jsonify({"error": "OPERATOR_PASSCODE not configured on server"}), 503

    role = requested_role if requested_role in {"admin", "sre", "viewer"} else "sre"
    token = issue_auth_token(username, role)
    return jsonify({"token": token, "username": username, "role": role})


@auth_bp.get("/me")
def whoami():
    actor = resolve_request_actor()
    return jsonify(
        {
            **actor,
            "require_auth": bool(current_app.config.get("REQUIRE_AUTH", False)),
        }
    )
