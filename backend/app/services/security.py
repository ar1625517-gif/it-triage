"""Authentication, role-based access control (RBAC), and input sanitization."""

from __future__ import annotations

import functools
import re
from typing import Callable

from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
VALID_ROLES = {"admin", "sre", "developer", "user", "viewer"}


def sanitize_text(value: str | None, max_len: int = 500) -> str:
    """Strip unsafe control characters and bound string length."""
    if not value:
        return ""
    cleaned = CONTROL_CHARS_RE.sub("", str(value)).strip()
    return cleaned[:max_len]


def issue_auth_token(username: str, role: str) -> str:
    """Create a signed expiring operator token."""
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"])
    return serializer.dumps({"username": username, "role": role}, salt="it-triage-auth")


def verify_auth_token(token: str, max_age: int = 86400) -> dict | None:
    """Verify signed bearer token and return claims or None."""
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"])
    try:
        data = serializer.loads(token, salt="it-triage-auth", max_age=max_age)
        if isinstance(data, dict) and data.get("role") in VALID_ROLES:
            return data
        return None
    except (BadSignature, SignatureExpired):
        return None


def resolve_request_actor() -> dict[str, str]:
    """Resolve authenticated operator identity from Bearer token or explicit role header."""
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        claims = verify_auth_token(token)
        if claims:
            return {"username": claims["username"], "role": claims["role"], "authenticated": "true"}
        return {"username": "anonymous", "role": "invalid", "authenticated": "false"}

    header_role = (request.headers.get("X-Operator-Role") or "").strip().lower()
    header_user = sanitize_text(request.headers.get("X-Operator-User"), 64)
    if header_role in VALID_ROLES and not current_app.config.get("REQUIRE_AUTH", False):
        return {
            "username": header_user or f"{header_role}-operator",
            "role": header_role,
            "authenticated": "header",
        }

    if current_app.config.get("REQUIRE_AUTH", False):
        return {"username": "anonymous", "role": "anonymous", "authenticated": "false"}

    # Open local dev mode when REQUIRE_AUTH=false and no restrictive header set
    return {"username": header_user or "local-sre", "role": "sre", "authenticated": "dev-mode"}


def require_role(*allowed_roles: str) -> Callable:
    """Enforce RBAC permissions on sensitive operational endpoints."""

    def decorator(fn: Callable) -> Callable:
        @functools.wraps(fn)
        def wrapper(*args, **kwargs):
            actor = resolve_request_actor()
            g.current_actor = actor
            if actor["role"] not in allowed_roles:
                status = 401 if actor["role"] in {"anonymous", "invalid"} else 403
                try:
                    from .notification_service import notify_security_event

                    notify_security_event(
                        endpoint=request.path,
                        actor=actor["username"],
                        role=actor["role"],
                        status_code=status,
                    )
                except Exception:
                    pass
                return (
                    jsonify(
                        {
                            "error": "Authorization required or insufficient permissions",
                            "required_roles": list(allowed_roles),
                            "current_role": actor["role"],
                        }
                    ),
                    status,
                )
            return fn(*args, **kwargs)

        return wrapper

    return decorator
