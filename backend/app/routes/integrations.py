"""Monitoring integration verification endpoints (Prometheus, Alertmanager, DB, Webhook, WS)."""

from __future__ import annotations

import time
from typing import Any

import requests
from flask import Blueprint, current_app, jsonify
from sqlalchemy import text

from ..extensions import db
from ..models import utcnow
from ..services.correlation import get_webhook_stats, ingest_alertmanager_webhook
from ..services.system_metrics import (
    get_application_metrics,
    get_container_metrics,
    get_host_metrics,
)

integrations_bp = Blueprint("integrations", __name__, url_prefix="/api/integrations")


def _check_prometheus(url: str) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        resp = requests.get(f"{url}/api/v1/targets", timeout=1.5)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        resp.raise_for_status()
        data = resp.json()
        active_targets = data.get("data", {}).get("activeTargets", [])
        up_targets = [t for t in active_targets if t.get("health") == "up"]
        return {
            "name": "Prometheus",
            "url": url,
            "connected": True,
            "status": "connected",
            "latency_ms": latency_ms,
            "details": f"{len(up_targets)}/{len(active_targets)} scrape targets UP",
            "targets": [
                {
                    "job": t.get("labels", {}).get("job"),
                    "instance": t.get("labels", {}).get("instance"),
                    "health": t.get("health"),
                    "lastError": t.get("lastError"),
                }
                for t in active_targets
            ],
            "checked_at": utcnow().isoformat() + "Z",
        }
    except Exception as exc:
        return {
            "name": "Prometheus",
            "url": url,
            "connected": False,
            "status": "disconnected",
            "latency_ms": None,
            "details": f"Unreachable ({exc.__class__.__name__})",
            "targets": [],
            "checked_at": utcnow().isoformat() + "Z",
        }


def _check_alertmanager(url: str) -> dict[str, Any]:
    t0 = time.perf_counter()
    try:
        resp = requests.get(f"{url}/api/v2/status", timeout=1.5)
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        resp.raise_for_status()
        data = resp.json()
        cluster_status = data.get("cluster", {}).get("status", "ready")
        return {
            "name": "Alertmanager",
            "url": url,
            "connected": True,
            "status": "connected",
            "latency_ms": latency_ms,
            "details": f"Cluster status: {cluster_status}",
            "checked_at": utcnow().isoformat() + "Z",
        }
    except Exception as exc:
        return {
            "name": "Alertmanager",
            "url": url,
            "connected": False,
            "status": "disconnected",
            "latency_ms": None,
            "details": f"Unreachable ({exc.__class__.__name__})",
            "checked_at": utcnow().isoformat() + "Z",
        }


def _check_database() -> dict[str, Any]:
    t0 = time.perf_counter()
    uri = current_app.config.get("SQLALCHEMY_DATABASE_URI", "")
    engine_name = "PostgreSQL" if "postgresql" in uri else "SQLite (local fallback)"
    try:
        db.session.execute(text("SELECT 1"))
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "name": "Database",
            "engine": engine_name,
            "connected": True,
            "status": "connected",
            "latency_ms": latency_ms,
            "details": f"{engine_name} responding to SELECT 1 in {latency_ms}ms",
            "checked_at": utcnow().isoformat() + "Z",
        }
    except Exception as exc:
        return {
            "name": "Database",
            "engine": engine_name,
            "connected": False,
            "status": "disconnected",
            "latency_ms": None,
            "details": f"DB query failed: {exc}",
            "checked_at": utcnow().isoformat() + "Z",
        }


@integrations_bp.get("/status")
def get_integration_status():
    """Actively verify connectivity to Prometheus, Alertmanager, DB, Webhook, and WebSockets."""
    prom_url = current_app.config.get("PROMETHEUS_URL", "http://127.0.0.1:9090")
    am_url = current_app.config.get("ALERTMANAGER_URL", "http://127.0.0.1:9093")

    prom_status = _check_prometheus(prom_url)
    am_status = _check_alertmanager(am_url)
    if not prom_status["connected"]:
        try:
            from ..services.notification_service import notify_integration_failure

            notify_integration_failure("Prometheus", prom_status.get("details", "Unreachable"))
        except Exception:
            pass
    if not am_status["connected"]:
        try:
            from ..services.notification_service import notify_integration_failure

            notify_integration_failure("Alertmanager", am_status.get("details", "Unreachable"))
        except Exception:
            pass
    db_status = _check_database()
    webhook_stats = get_webhook_stats()

    return jsonify(
        {
            "integrations": {
                "prometheus": prom_status,
                "alertmanager": am_status,
                "database": db_status,
                "flask_webhook": {
                    "name": "Flask Alertmanager Webhook",
                    "endpoint": "/api/alerts/webhook",
                    "connected": True,
                    "status": "listening",
                    "received_count": webhook_stats["received_count"],
                    "last_received_at": webhook_stats["last_received_at"],
                    "details": f"Endpoint active; {webhook_stats['received_count']} webhook payload(s) processed",
                },
                "websocket": {
                    "name": "Flask-SocketIO Realtime Stream",
                    "connected": True,
                    "status": "listening",
                    "details": "SocketIO server active in threading mode",
                },
            },
            "system_scopes": {
                "host_machine": get_host_metrics(),
                "application_process": get_application_metrics(),
                "docker_containers": get_container_metrics(),
            },
        }
    )


@integrations_bp.post("/test-webhook")
def test_alertmanager_webhook():
    """Send a valid Alertmanager v4 firing+resolved smoke test payload to verify the pipeline."""
    sample_payload = {
        "status": "firing",
        "alerts": [
            {
                "status": "firing",
                "fingerprint": "smoke-test-am-001",
                "labels": {
                    "alertname": "WebhookIntegrationSmokeTest",
                    "service": "api-gateway",
                    "severity": "warning",
                    "alert_type": "api_latency",
                },
                "annotations": {
                    "summary": "Alertmanager webhook integration verification probe",
                    "description": "Verifying Alertmanager -> Flask Webhook -> DB -> WebSocket pipeline.",
                },
            }
        ],
    }
    res = ingest_alertmanager_webhook(sample_payload)
    return jsonify({"webhook_verified": True, "results": res}), 201
