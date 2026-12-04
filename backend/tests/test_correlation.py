"""Tests for alert ingestion, deduplication, and dependency-aware correlation."""

from __future__ import annotations

from app.extensions import db
from app.models import Alert, Incident
from app.services.correlation import ingest_alert, ingest_alertmanager_webhook


def test_alert_deduplication(app):
    res1 = ingest_alert(
        {
            "source": "Prometheus",
            "service_slug": "auth-service",
            "severity": "P2",
            "alert_type": "high_cpu",
            "title": "Auth CPU Spike Test",
            "description": "CPU > 90%",
        }
    )
    assert res1["deduplicated"] is False
    alert_id = res1["alert"]["id"]

    res2 = ingest_alert(
        {
            "source": "Prometheus",
            "service_slug": "auth-service",
            "severity": "P2",
            "alert_type": "high_cpu",
            "title": "Auth CPU Spike Test",
            "description": "CPU > 90%",
        }
    )
    assert res2["deduplicated"] is True
    assert res2["alert"]["id"] == alert_id
    assert res2["alert"]["duplicate_count"] == 2


def test_topology_correlation_groups_upstream_and_downstream(app):
    # Fire downstream alert on order-service first
    r1 = ingest_alert(
        {
            "source": "OpenTelemetry",
            "service_slug": "order-service",
            "severity": "P2",
            "alert_type": "api_latency",
            "title": "Order Service High Latency",
        }
    )
    inc_id = r1["incident_id"]
    assert inc_id is not None

    # Fire related alert on api-gateway (upstream caller of order-service)
    r2 = ingest_alert(
        {
            "source": "Prometheus",
            "service_slug": "api-gateway",
            "severity": "P1",
            "alert_type": "service_unavailable",
            "title": "API Gateway 503 Errors",
        }
    )
    assert r2["incident_id"] == inc_id
    inc = db.session.get(Incident, inc_id)
    assert inc.severity == "P1"
    assert "order-service" in inc.affected_services_json
    assert "api-gateway" in inc.affected_services_json


def test_alertmanager_webhook_parsing(app):
    results = ingest_alertmanager_webhook(
        {
            "alerts": [
                {
                    "fingerprint": "am-redis-test-01",
                    "labels": {
                        "alertname": "RedisHighMemory",
                        "service": "redis-cache",
                        "severity": "warning",
                        "alert_type": "high_memory",
                    },
                    "annotations": {"summary": "Redis memory > 85%"},
                }
            ]
        }
    )
    assert len(results) == 1
    alert = Alert.query.filter_by(fingerprint="am-redis-test-01").first()
    assert alert is not None
    assert alert.severity == "P3"
    assert alert.source == "Alertmanager"
