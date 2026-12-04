"""Tests for all 8 predefined runbooks, risk-gated contracts, verification & escalation."""

from __future__ import annotations

import pytest

from app.extensions import db
from app.models import Incident, IncidentMemory, RemediationContract, Runbook
from app.services.correlation import ingest_alert
from app.services.investigation_engine import investigate_incident
from app.services.runbook_engine import (
    approve_contract,
    create_remediation_contract,
    execute_remediation_contract,
    reject_contract,
)


def test_eight_predefined_runbooks_seeded(app):
    runbooks = Runbook.query.order_by(Runbook.runbook_id.asc()).all()
    codes = [r.runbook_id for r in runbooks]
    assert codes == [
        "RB-001",
        "RB-002",
        "RB-003",
        "RB-004",
        "RB-005",
        "RB-006",
        "RB-007",
        "RB-008",
    ]
    for rb in runbooks:
        assert rb.preconditions_json
        assert rb.diagnostic_steps_json
        assert rb.remediation_steps_json
        assert rb.verification_checks_json
        assert rb.rollback_steps_json


def test_high_risk_contract_requires_human_approval(app):
    active_inc = Incident.query.filter_by(code="INC-2026-003").first()
    assert active_inc is not None

    contract = RemediationContract.query.filter_by(incident_id=active_inc.id).first()
    assert contract.requires_approval is True
    assert contract.approval_status == "pending"

    with pytest.raises(PermissionError):
        execute_remediation_contract(contract.id)

    before_mem_count = IncidentMemory.query.count()
    result = approve_contract(contract.id, approver="lead-sre")
    assert result["verified"] is True
    assert result["contract"]["execution_status"] == "succeeded"
    assert result["incident"]["status"] == "resolved"
    assert IncidentMemory.query.count() == before_mem_count + 1


def test_failed_verification_triggers_rollback_and_escalation(app):
    res = ingest_alert(
        {
            "source": "Prometheus",
            "service_slug": "order-service",
            "severity": "P2",
            "alert_type": "service_unavailable",
            "title": "Order Service Health Check Failed",
        }
    )
    inc_id = res["incident_id"]
    investigate_incident(inc_id)
    created = create_remediation_contract(
        inc_id, runbook_code="RB-001", auto_execute_if_safe=False
    )
    contract_id = created["contract"]["id"]

    # Manually approve then simulate failed verification
    contract = db.session.get(RemediationContract, contract_id)
    contract.approval_status = "approved"
    out = execute_remediation_contract(
        contract_id, actor="sre-tester", simulate_verification_failure=True
    )
    assert out["verified"] is False
    assert out["contract"]["execution_status"] == "rolled_back"
    assert out["incident"]["status"] == "escalated"


def test_contract_rejection_escalates_incident(app):
    res = ingest_alert(
        {
            "source": "Prometheus",
            "service_slug": "payment-service",
            "severity": "P1",
            "alert_type": "error_spike",
            "title": "Payment Error Spike Reject Test",
        }
    )
    inc_id = res["incident_id"]
    created = create_remediation_contract(
        inc_id, runbook_code="RB-007", auto_execute_if_safe=False
    )
    out = reject_contract(created["contract"]["id"], actor="sec-ops", reason="Manual freeze")
    assert out["contract"]["approval_status"] == "rejected"
    assert out["incident"]["status"] == "escalated"
