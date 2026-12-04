"""Phase 13 tests: RCA 2.0, Simulator Isolation, 20-Alert Correlation, Anomaly Detection, Copilot, Analytics & RBAC."""

from __future__ import annotations

from datetime import timedelta

from app.extensions import db
from app.models import Alert, Incident, LogEntry, MetricSample, Service, utcnow
from app.services.correlation import ingest_alert
from app.services.investigation_engine import investigate_incident


def test_security_headers_and_rbac_auth(app, client):
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.headers.get("X-Content-Type-Options") == "nosniff"
    assert health.headers.get("X-Frame-Options") == "DENY"

    # Viewer role is forbidden from approving contracts or running simulations
    forbidden = client.post(
        "/api/simulate/scenario",
        json={"scenario": "memory_leak"},
        headers={"X-Operator-Role": "viewer"},
    )
    assert forbidden.status_code == 403

    # Test strict REQUIRE_AUTH mode with Bearer token login
    app.config["REQUIRE_AUTH"] = True
    try:
        unauth = client.post("/api/simulate/reset")
        assert unauth.status_code == 401

        bad_login = client.post(
            "/api/auth/login",
            json={"username": "arjun", "password": "wrong", "role": "sre"},
        )
        assert bad_login.status_code == 401

        good_login = client.post(
            "/api/auth/login",
            json={"username": "arjun", "password": "pytest-passcode", "role": "sre"},
        )
        assert good_login.status_code == 200
        token = good_login.get_json()["token"]

        authed = client.post(
            "/api/simulate/reset",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert authed.status_code == 200
    finally:
        app.config["REQUIRE_AUTH"] = False


def test_rca_inconclusive_when_insufficient_evidence(app):
    # Recover all services to healthy & clear error logs so genuinely no anomalies exist
    LogEntry.query.delete()
    for svc in Service.query.all():
        svc.status = "healthy"
        svc.active_failure_mode = None
        svc.cpu_pct = None
        svc.memory_pct = None
        svc.disk_pct = 30.0
        svc.latency_ms = 25.0
        svc.error_rate = 0.0
    db.session.commit()

    res = ingest_alert(
        {
            "source": "SyntheticCheck",
            "service_slug": "api-gateway",
            "severity": "P4",
            "alert_type": "custom_informational_ping",
            "title": "Minor transient check blip",
            "description": "Single check blip with healthy services",
        }
    )
    out = investigate_incident(res["incident_id"])
    inv = out["investigation"]
    assert inv["inconclusive"] is True
    assert inv["probable_cause"]["verification_status"] == "inconclusive"
    assert len(inv["unknown_or_unavailable_evidence"]) >= 1
    assert len(inv["recommended_investigation_steps"]) >= 1


def test_failure_impact_simulator_isolation_and_reset(client):
    # 1. Read-only impact preview must not create incidents or mutate services
    before_inc_count = Incident.query.count()
    preview = client.post(
        "/api/simulate/impact-preview",
        json={"service_slug": "postgres-primary", "failure_mode": "database_unavailability"},
    )
    assert preview.status_code == 200
    pdata = preview.get_json()
    assert pdata["isolated"] is True
    assert len(pdata["directly_affected_services"]) >= 2
    assert len(pdata["indirectly_affected_services"]) >= 1
    assert Incident.query.count() == before_inc_count

    # 2. Trigger labeled custom simulation + reset clears ONLY simulated incidents
    sim = client.post(
        "/api/simulate/custom",
        json={
            "service_slug": "order-service",
            "failure_mode": "high_cpu",
            "auto_pipeline": False,
        },
    )
    assert sim.status_code == 201
    sim_inc = db.session.get(Incident, sim.get_json()["incident_id"])
    assert sim_inc.is_simulated is True

    # Real incident INC-2026-003 remains open when resetting simulation
    reset = client.post("/api/simulate/reset")
    assert reset.status_code == 200
    db.session.refresh(sim_inc)
    assert sim_inc.status == "resolved"

    real_inc = Incident.query.filter_by(code="INC-2026-003").first()
    assert real_inc.status == "awaiting_approval"


def test_twenty_related_alerts_correlate_into_single_incident(app, client):
    # First resolve existing active incident so cascade opens cleanly
    client.post("/api/simulate/recover-all")
    before = Incident.query.count()

    alerts_batch = []
    services = ["postgres-primary", "payment-service", "payment-api", "order-service", "api-gateway"]
    for i in range(20):
        svc = services[i % len(services)]
        alerts_batch.append(
            {
                "status": "firing",
                "fingerprint": f"storm-fp-{i}",
                "labels": {
                    "alertname": f"CascadeStormAlert{i}",
                    "service": svc,
                    "severity": "critical" if svc == "postgres-primary" else "high",
                    "alert_type": "database_connection_failure",
                },
                "annotations": {"summary": f"Cascading failure alert #{i} on {svc}"},
            }
        )

    resp = client.post("/api/alerts/webhook", json={"alerts": alerts_batch})
    assert resp.status_code == 201
    assert Incident.query.count() == before + 1
    newest = Incident.query.order_by(Incident.id.desc()).first()
    assert len(newest.alerts) == 20
    assert newest.correlation_explanation


def test_statistical_anomaly_detection_and_copilot_and_analytics(app, client):
    svc = Service.query.filter_by(slug="auth-service").first()
    now = utcnow()
    # Insert stable historical samples (~20% CPU) then jump auth-service CPU to 78% (z-score spike without breaching 85% static threshold)
    for i in range(10):
        db.session.add(
            MetricSample(
                service_id=svc.id,
                timestamp=now - timedelta(minutes=12 - i),
                cpu_pct=20.0 + (i % 2),
                memory_pct=40.0,
                latency_ms=30.0,
                error_rate=0.1,
            )
        )
    svc.cpu_pct = 78.0
    db.session.commit()

    anom_res = client.get("/api/telemetry/anomalies")
    assert anom_res.status_code == 200
    anomalies = anom_res.get_json()["anomalies"]
    auth_cpu = [a for a in anomalies if a["service_slug"] == "auth-service" and a["metric"] == "cpu_pct"]
    assert len(auth_cpu) == 1
    assert auth_cpu[0]["detection_kind"] == "statistical_anomaly"
    assert auth_cpu[0]["z_score"] >= 2.0

    # Copilot grounded response
    cop = client.post(
        "/api/copilot/ask",
        json={"question": "Why did this incident occur and which runbook should be used?"},
    )
    assert cop.status_code == 200
    cdata = cop.get_json()
    assert cdata["mode"] == "deterministic-grounded"
    assert "INC-2026-003" in cdata["references"]

    # Analytics endpoint
    ana = client.get("/api/memory/analytics")
    assert ana.status_code == 200
    adata = ana.get_json()
    assert "mttd_seconds" in adata
    assert "mttr_seconds" in adata
    assert "successful_remediation_rate_pct" in adata
    assert adata["total_incidents"] >= 3


def test_runbook_enriched_metadata_timeout_rollback_and_memory_audit(app, client):
    from app.models import IncidentMemory, RemediationContract
    from app.services.runbook_engine import approve_contract, execute_remediation_contract

    rb_res = client.get("/api/runbooks")
    assert rb_res.status_code == 200
    runbooks = rb_res.get_json()["runbooks"]
    assert len(runbooks) >= 8
    first = runbooks[0]
    for field in (
        "trigger_conditions",
        "execution_steps",
        "required_permissions",
        "timeout_sec",
        "success_criteria",
        "failure_handling",
        "rollback_strategy",
    ):
        assert field in first
        assert first[field]

    # Create / pick an incident with a contract and simulate timeout during execution
    client.post("/api/simulate/recover-all")
    sim = client.post(
        "/api/simulate/custom",
        json={"service_slug": "payment-service", "failure_mode": "high_memory", "auto_pipeline": False},
    )
    assert sim.status_code == 201
    inc_id = sim.get_json()["incident_id"]
    inv = client.post(f"/api/incidents/{inc_id}/investigate")
    assert inv.status_code == 200
    prop = client.post(f"/api/incidents/{inc_id}/remediate")
    assert prop.status_code == 201
    contract_id = prop.get_json()["contract"]["id"]

    contract_obj = db.session.get(RemediationContract, contract_id)
    contract_obj.approval_status = "approved"
    contract_obj.approved_by = "admin-tester"
    db.session.commit()
    timeout_res = execute_remediation_contract(contract_id, actor="admin-tester", simulate_timeout=True)
    assert timeout_res["timed_out"] is True
    assert timeout_res["contract"]["execution_status"] == "timed_out"
    assert timeout_res["incident"]["status"] == "escalated"

    mem = IncidentMemory.query.filter_by(incident_id=inc_id).order_by(IncidentMemory.id.desc()).first()
    assert mem is not None
    mem_dict = mem.to_dict()
    assert mem_dict["approval_details"]["approved_by"] == "admin-tester"
    assert len(mem_dict["remediation_actions"]) > 0


def test_simulator_business_impact_and_expected_alerts(app, client):
    preview = client.post(
        "/api/simulate/impact-preview",
        json={"service_slug": "postgres-primary", "failure_mode": "database_unavailability"},
    )
    assert preview.status_code == 200
    body = preview.get_json()
    assert body["isolated"] is True
    assert body["business_impact"]["blast_radius_count"] >= 2
    assert "sla_risk" in body["business_impact"]
    assert "customer_impact" in body["business_impact"]
    assert len(body["expected_alerts"]) >= 1


def test_security_input_validation_sqli_cors_and_token_tampering(app, client):
    # SQLi-like payload in search query must not 500 or leak DB structure
    sqli_inc = client.get("/api/incidents?q=' OR 1=1; DROP TABLE incidents; --")
    assert sqli_inc.status_code == 200
    sqli_mem = client.get("/api/memory/search?q=' UNION SELECT 1,2,3 --")
    assert sqli_mem.status_code == 200

    # Oversized / malformed alert input still safely parameterized or rejected with 400
    bad_alert = client.post("/api/alerts", json={"service": "", "title": "<script>alert(1)</script>"})
    assert bad_alert.status_code == 400

    # CORS headers verified
    health = client.get("/api/health", headers={"Origin": "http://127.0.0.1:5173"})
    assert health.status_code == 200
    assert health.headers.get("Access-Control-Allow-Origin") == "http://127.0.0.1:5173"

    # Tampered token rejected when REQUIRE_AUTH=True
    app.config["REQUIRE_AUTH"] = True
    app.config["OPERATOR_PASSCODE"] = "secret-test-pass"
    try:
        tampered = client.post(
            "/api/services/probe",
            headers={"Authorization": "Bearer tampered.token.payload"},
        )
        assert tampered.status_code == 401
    finally:
        app.config["REQUIRE_AUTH"] = False
        app.config["OPERATOR_PASSCODE"] = ""
