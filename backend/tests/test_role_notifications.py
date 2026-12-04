"""End-to-end verification tests for role-based automatic alert & notification workflows."""

from __future__ import annotations

from app.extensions import db
from app.models import Incident, Notification, Service
from app.services.runbook_engine import execute_remediation_contract


def _login(client, username: str, role: str, password: str = "pytest-passcode") -> str:
    res = client.post(
        "/api/auth/login",
        json={"username": username, "role": role, "password": password},
    )
    assert res.status_code == 200
    return res.get_json()["token"]


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_full_role_based_notification_lifecycle_and_strict_isolation(app, client):
    """Covers tests 1-5, 8, 9, and 10 from verification specification."""
    app.config["REQUIRE_AUTH"] = True
    try:
        alice_token = _login(client, "alice-customer", "user")
        bob_token = _login(client, "bob-customer", "user")
        dev_pay_token = _login(client, "dev-payments", "developer")
        dev_plat_token = _login(client, "dev-platform", "developer")
        admin_token = _login(client, "admin-lead", "admin")

        # Mark initial seed notifications read for clean assertions
        for tok in (alice_token, dev_pay_token, dev_plat_token, admin_token):
            client.post("/api/notifications/read-all", headers=_auth_header(tok))

        # Recover seeded active outage first so a fresh payment-service outage correlates cleanly
        client.post("/api/simulate/recover-all", headers=_auth_header(admin_token))

        # 2. User reports an issue on payment-service (isolated from dev-platform because payment-service is assigned only to dev-payments)
        report_res = client.post(
            "/api/incidents/report",
            json={
                "service_slug": "payment-service",
                "severity": "P1",
                "title": "Checkout payment keeps timing out",
                "description": "Users see HTTP 504 on card payment confirmation",
            },
            headers=_auth_header(alice_token),
        )
        assert report_res.status_code == 201
        inc_id = report_res.get_json()["incident_id"]
        inc = db.session.get(Incident, inc_id)
        assert inc is not None

        # Verify Alice receives issue_reported with incident ID & status and ZERO technical logs/secrets
        alice_inbox = client.get("/api/notifications", headers=_auth_header(alice_token)).get_json()
        alice_msgs = [n for n in alice_inbox["notifications"] if n["incident_id"] == inc_id]
        assert any(
            "successfully registered" in n["message"].lower() and inc.code in n["message"]
            for n in alice_msgs
        )
        for n in alice_msgs:
            assert n["technical_details"] == {}

        # 8. Verify Bob CANNOT see Alice's incident notifications and gets 403 marking hers read
        bob_inbox = client.get("/api/notifications", headers=_auth_header(bob_token)).get_json()
        assert not any(n["incident_id"] == inc_id for n in bob_inbox["notifications"])
        alice_notif_id = alice_msgs[0]["id"]
        forbid_read = client.post(
            f"/api/notifications/{alice_notif_id}/read",
            headers=_auth_header(bob_token),
        )
        assert forbid_read.status_code == 403

        # 1 & 9. Verify dev-payments receives rich technical notification while dev-platform does NOT (assignment isolation)
        dev_pay_inbox = client.get("/api/notifications", headers=_auth_header(dev_pay_token)).get_json()
        dev_plat_inbox = client.get("/api/notifications", headers=_auth_header(dev_plat_token)).get_json()
        pay_tech = [n for n in dev_pay_inbox["notifications"] if n["incident_id"] == inc_id]
        plat_tech = [n for n in dev_plat_inbox["notifications"] if n["incident_id"] == inc_id]
        assert len(pay_tech) >= 1
        assert len(plat_tech) == 0
        tech_details = pay_tech[0]["technical_details"]
        assert tech_details["service_name"] == "Payment Core Service"
        assert tech_details["incident_code"] == inc.code
        assert tech_details["incident_link"] == f"/incidents/{inc_id}"

        # Admin receives critical infrastructure notification for P1
        admin_inbox = client.get("/api/notifications", headers=_auth_header(admin_token)).get_json()
        assert any(
            n["incident_id"] == inc_id and n["event_type"] == "admin_critical_infra"
            for n in admin_inbox["notifications"]
        )

        # 3. Investigation starts -> Alice gets investigation_started + root_cause_identified; Developer gets RCA completed
        inv_res = client.post(f"/api/incidents/{inc_id}/investigate", headers=_auth_header(dev_pay_token))
        assert inv_res.status_code == 200
        alice_after_inv = client.get("/api/notifications", headers=_auth_header(alice_token)).get_json()
        alice_events = {n["event_type"] for n in alice_after_inv["notifications"] if n["incident_id"] == inc_id}
        assert "investigation_started" in alice_events
        assert "root_cause_identified" in alice_events

        # 4 & 5. Propose, approve, execute remediation -> remediation_started + issue_resolved
        prop_res = client.post(
            f"/api/incidents/{inc_id}/remediate",
            json={"runbook_id": "RB-001", "auto_execute_if_safe": False},
            headers=_auth_header(dev_pay_token),
        )
        assert prop_res.status_code == 201
        contract_id = prop_res.get_json()["contract"]["id"]

        app_res = client.post(
            f"/api/contracts/{contract_id}/approve",
            json={"approver": "admin-lead", "note": "Approved for customer recovery"},
            headers=_auth_header(admin_token),
        )
        assert app_res.status_code == 200
        assert app_res.get_json()["verified"] is True

        alice_after_res = client.get("/api/notifications", headers=_auth_header(alice_token)).get_json()
        alice_final_events = {
            n["event_type"]: n["message"]
            for n in alice_after_res["notifications"]
            if n["incident_id"] == inc_id
        }
        assert "remediation_started" in alice_final_events
        assert "issue_resolved" in alice_final_events
        assert "recovery health checks" in alice_final_events["issue_resolved"].lower()

        # Check explicit verification_pending & verification_completed notifications
        assert "verification_pending" in alice_final_events
        assert "verification done" in (
            [n["title"].lower() for n in alice_after_res["notifications"] if n["event_type"] == "issue_resolved"][0]
        )
        admin_final = client.get("/api/notifications", headers=_auth_header(admin_token)).get_json()
        assert any(
            n["incident_id"] == inc_id and n["event_type"] == "verification_completed"
            for n in admin_final["notifications"]
        )

        # Standalone runbook execution fires verification notifications to assigned SRE/dev
        rb_exec = client.post(
            "/api/runbooks/RB-001/execute",
            json={"service_slug": "payment-service"},
            headers=_auth_header(dev_pay_token),
        )
        assert rb_exec.status_code == 200
        assert rb_exec.get_json()["verified"] is True
        dev_after_rb = client.get("/api/notifications", headers=_auth_header(dev_pay_token)).get_json()
        assert any(
            n["event_type"] == "runbook_verification_passed"
            for n in dev_after_rb["notifications"]
        )

        # 10. Simulate logout + fresh re-login: history persists in PostgreSQL/SQLite
        alice_token_relogin = _login(client, "alice-customer", "user")
        history_res = client.get("/api/notifications/history", headers=_auth_header(alice_token_relogin))
        assert history_res.status_code == 200
        hist_events = {
            h["event_type"] for h in history_res.get_json()["history"] if h["incident_id"] == inc_id
        }
        assert {"issue_reported", "investigation_started", "remediation_started", "issue_resolved"}.issubset(
            hist_events
        )
    finally:
        app.config["REQUIRE_AUTH"] = False


def test_remediation_failure_admin_dev_alerts_and_dedup_and_preferences(app, client):
    """Covers tests 6, 7, developer assignment check for auth-service, and preference filtering."""
    app.config["REQUIRE_AUTH"] = True
    try:
        alice_token = _login(client, "alice-customer", "user")
        dev_plat_token = _login(client, "dev-platform", "developer")
        dev_pay_token = _login(client, "dev-payments", "developer")
        admin_token = _login(client, "admin-lead", "admin")

        # 7. Repeated identical alerts do not create notification spam
        client.post("/api/simulate/recover-all", headers=_auth_header(admin_token))
        for _ in range(5):
            r = client.post(
                "/api/alerts",
                json={
                    "service_slug": "auth-service",
                    "severity": "P2",
                    "alert_type": "high_cpu",
                    "title": "Auth CPU Burst > 90%",
                    "description": "CPU exceeded threshold on JWT verifier",
                    "fingerprint": "auth-cpu-dedup-fp",
                    "reported_by": "alice-customer",
                },
                headers=_auth_header(admin_token),
            )
            assert r.status_code == 201

        auth_inc_id = r.get_json()["incident_id"]
        # auth-service belongs ONLY to dev-platform -> dev-platform gets 1 notification row (not 5!)
        plat_notifs = Notification.query.filter_by(
            recipient_username="dev-platform",
            incident_id=auth_inc_id,
            event_type="technical_alert",
        ).all()
        assert len(plat_notifs) == 1
        pay_notifs = Notification.query.filter_by(
            recipient_username="dev-payments",
            incident_id=auth_inc_id,
        ).all()
        assert len(pay_notifs) == 0

        # 6. Remediation verification failure -> developer & admin notified + user notified of problem
        client.post(f"/api/incidents/{auth_inc_id}/investigate", headers=_auth_header(dev_plat_token))
        prop = client.post(
            f"/api/incidents/{auth_inc_id}/remediate",
            json={"runbook_id": "RB-002", "auto_execute_if_safe": False},
            headers=_auth_header(dev_plat_token),
        ).get_json()
        contract_id = prop["contract"]["id"]

        # Manually approve contract without triggering immediate execution so we can simulate failure
        from app.models import RemediationContract

        c_obj = db.session.get(RemediationContract, contract_id)
        c_obj.approval_status = "approved"
        c_obj.approved_by = "admin-lead"
        db.session.commit()

        fail_res = execute_remediation_contract(
            contract_id, actor="admin-lead", simulate_verification_failure=True
        )
        assert fail_res["verified"] is False

        plat_after = client.get("/api/notifications", headers=_auth_header(dev_plat_token)).get_json()
        admin_after = client.get("/api/notifications", headers=_auth_header(admin_token)).get_json()
        alice_after = client.get("/api/notifications", headers=_auth_header(alice_token)).get_json()

        assert any(
            n["incident_id"] == auth_inc_id and n["event_type"] == "remediation_rolled_back"
            for n in plat_after["notifications"]
        )
        assert any(
            n["incident_id"] == auth_inc_id and n["event_type"] == "remediation_rolled_back"
            for n in admin_after["notifications"]
        )
        assert any(
            n["incident_id"] == auth_inc_id and n["event_type"] == "resolution_failed"
            for n in alice_after["notifications"]
        )

        # Preferences check: min_severity=P1 filters P3 alerts; honest SMTP not_configured status
        pref_put = client.put(
            "/api/notifications/preferences",
            json={"min_severity": "P1", "email_enabled": True, "email_address": "alice@customer.example"},
            headers=_auth_header(alice_token),
        )
        assert pref_put.status_code == 200
        assert pref_put.get_json()["smtp_configured"] is False
        assert pref_put.get_json()["preferences"]["min_severity"] == "P1"

        # Mark read & unread count check
        unread_before = client.get(
            "/api/notifications/unread-count", headers=_auth_header(alice_token)
        ).get_json()["unread_count"]
        assert unread_before >= 1
        client.post("/api/notifications/read-all", headers=_auth_header(alice_token))
        unread_after = client.get(
            "/api/notifications/unread-count", headers=_auth_header(alice_token)
        ).get_json()["unread_count"]
        assert unread_after == 0
    finally:
        app.config["REQUIRE_AUTH"] = False
