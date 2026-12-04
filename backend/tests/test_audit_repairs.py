"""Acceptance tests verifying all 4 audit repairs against real probes & psutil."""

from __future__ import annotations

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from werkzeug.serving import make_server

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.extensions import db
from app.models import Alert, Incident, Service
from app.services.telemetry import probe_all_services
from services.microservice_node import create_node_app


def test_real_psutil_and_application_metrics(client):
    resp = client.get("/api/dashboard/overview")
    assert resp.status_code == 200
    data = resp.get_json()

    host = data["host_metrics"]
    assert host["available"] is True
    assert host["source"] == "psutil-host"
    assert isinstance(host["cpu_pct"], float)
    assert host["memory_total_mb"] > 0
    assert host["memory_available_mb"] > 0
    assert host["disk_available_gb"] > 0
    assert host["timestamp"].endswith("Z")

    app_m = data["application_metrics"]
    assert app_m["available"] is True
    assert app_m["pid"] > 0
    assert app_m["total_requests"] >= 1

    ctr = data["container_metrics"]
    assert ctr["available"] is False


def test_service_stop_and_restart_detection(app):
    svc = Service.query.filter_by(slug="order-service").first()
    node = create_node_app("order-service", "Order Processing Service")

    server = make_server("127.0.0.1", 0, node)
    port = server.server_port
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        svc.health_endpoint = f"http://127.0.0.1:{port}/health"
        db.session.commit()

        probe_all_services(force=True, auto_alert=True)
        db.session.refresh(svc)
        assert svc.status == "healthy"
        assert svc.monitoring_status == "active"
        assert svc.response_time_ms is not None
        assert svc.metric_source == "psutil-process"
    finally:
        server.shutdown()
        server.server_close()

    # Now service is genuinely stopped -> next probe must report STOPPED and create incident
    probe_all_services(force=True, auto_alert=True)
    db.session.refresh(svc)
    assert svc.status == "stopped"
    assert svc.monitoring_status == "unreachable"
    assert svc.cpu_pct is None
    assert svc.memory_pct is None
    assert svc.response_time_ms is None

    outage_alert = Alert.query.filter_by(fingerprint="probe-down-order-service").first()
    assert outage_alert is not None
    assert outage_alert.status in {"firing", "correlated"}

    # Restart on the same port -> probe must detect recovery & resolve alert
    restarted = make_server("127.0.0.1", port, node)
    t2 = threading.Thread(target=restarted.serve_forever, daemon=True)
    t2.start()
    try:
        probe_all_services(force=True, auto_alert=True)
        db.session.refresh(svc)
        db.session.refresh(outage_alert)
        assert svc.status == "healthy"
        assert svc.response_time_ms is not None
        assert outage_alert.status == "resolved"
    finally:
        restarted.shutdown()
        restarted.server_close()


def test_integrations_status_truthfulness_and_prometheus_mock(app, client):
    # Unreachable ports -> must report disconnected, NOT green
    app.config["PROMETHEUS_URL"] = "http://127.0.0.1:59991"
    app.config["ALERTMANAGER_URL"] = "http://127.0.0.1:59992"

    res_down = client.get("/api/integrations/status")
    assert res_down.status_code == 200
    ints = res_down.get_json()["integrations"]
    assert ints["prometheus"]["connected"] is False
    assert ints["alertmanager"]["connected"] is False
    assert ints["database"]["connected"] is True

    # Spin up real HTTP server mocking Prometheus & Alertmanager endpoints
    class _MockHandler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            if "targets" in self.path:
                body = {"data": {"activeTargets": [{"labels": {"job": "backend"}, "health": "up"}]}}
            else:
                body = {"cluster": {"status": "ready"}}
            self.wfile.write(json.dumps(body).encode("utf-8"))

        def log_message(self, *_args):
            return

    mock_srv = HTTPServer(("127.0.0.1", 0), _MockHandler)
    t = threading.Thread(target=mock_srv.serve_forever, daemon=True)
    t.start()
    try:
        mock_url = f"http://127.0.0.1:{mock_srv.server_port}"
        app.config["PROMETHEUS_URL"] = mock_url
        app.config["ALERTMANAGER_URL"] = mock_url
        res_up = client.get("/api/integrations/status")
        ints_up = res_up.get_json()["integrations"]
        assert ints_up["prometheus"]["connected"] is True
        assert "1/1 scrape targets UP" in ints_up["prometheus"]["details"]
        assert ints_up["alertmanager"]["connected"] is True
    finally:
        mock_srv.shutdown()
        mock_srv.server_close()


def test_alertmanager_webhook_validation_idempotency_and_resolution(client):
    # Invalid payload must return 400
    bad = client.post("/api/alerts/webhook", json={"alerts": []})
    assert bad.status_code == 400

    # Firing Alertmanager webhook -> creates incident
    firing_payload = {
        "alerts": [
            {
                "status": "firing",
                "fingerprint": "am-fp-latency-99",
                "labels": {
                    "alertname": "HighAPILatency",
                    "service": "api-gateway",
                    "severity": "critical",
                    "alert_type": "api_latency",
                },
                "annotations": {"summary": "API Gateway P99 > 800ms"},
            }
        ]
    }
    r1 = client.post("/api/alerts/webhook", json=firing_payload)
    assert r1.status_code == 201
    inc_id = r1.get_json()["results"][0]["incident_id"]
    alert_id = r1.get_json()["results"][0]["alert"]["id"]

    # Duplicate webhook -> deduplicated, same incident_id
    r2 = client.post("/api/alerts/webhook", json=firing_payload)
    assert r2.status_code == 201
    assert r2.get_json()["results"][0]["deduplicated"] is True
    assert r2.get_json()["results"][0]["incident_id"] == inc_id

    # Acknowledge alert
    ack = client.post(f"/api/alerts/{alert_id}/acknowledge", json={"actor": "oncall-sre"})
    assert ack.status_code == 200
    assert ack.get_json()["alert"]["status"] == "acknowledged"

    # Resolved Alertmanager webhook -> resolves alert AND incident cleanly
    resolved_payload = {
        "alerts": [
            {
                "status": "resolved",
                "fingerprint": "am-fp-latency-99",
                "labels": {
                    "alertname": "HighAPILatency",
                    "service": "api-gateway",
                    "severity": "critical",
                    "alert_type": "api_latency",
                },
            }
        ]
    }
    r3 = client.post("/api/alerts/webhook", json=resolved_payload)
    assert r3.status_code == 201
    assert r3.get_json()["results"][0]["incident_resolved"] is True

    inc = db.session.get(Incident, inc_id)
    assert inc.status == "resolved"
    assert inc.resolved_at is not None
