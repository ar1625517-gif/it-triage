"""Runbook Center and Remediation Contract approval/execution endpoints."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from ..models import RemediationContract, Runbook
from ..services.runbook_engine import (
    approve_contract,
    execute_remediation_contract,
    reject_contract,
    run_standalone_runbook,
)
from ..services.security import require_role, sanitize_text

runbooks_bp = Blueprint("runbooks", __name__, url_prefix="/api")


@runbooks_bp.get("/runbooks")
def list_runbooks():
    runbooks = Runbook.query.order_by(Runbook.runbook_id.asc()).all()
    return jsonify({"runbooks": [r.to_dict() for r in runbooks]})


@runbooks_bp.post("/runbooks/<string:runbook_code>/execute")
@require_role("admin", "sre", "developer")
def execute_runbook_direct(runbook_code: str):
    payload = request.get_json(silent=True) or {}
    try:
        result = run_standalone_runbook(
            runbook_code=sanitize_text(runbook_code, 32),
            service_slug=sanitize_text(payload.get("service_slug"), 64) or None,
            actor=sanitize_text(payload.get("actor") or "sre-operator", 64),
        )
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404


@runbooks_bp.get("/contracts")
def list_contracts():
    status = request.args.get("approval_status")
    query = RemediationContract.query.order_by(RemediationContract.created_at.desc())
    if status and status != "all":
        query = query.filter(RemediationContract.approval_status == status)
    contracts = query.all()
    return jsonify({"contracts": [c.to_dict() for c in contracts]})


@runbooks_bp.post("/contracts/<int:contract_id>/approve")
@require_role("admin", "sre", "developer")
def approve_contract_route(contract_id: int):
    payload = request.get_json(silent=True) or {}
    try:
        result = approve_contract(
            contract_id=contract_id,
            approver=sanitize_text(payload.get("approver") or "sre-oncall", 64),
            note=sanitize_text(
                payload.get("note") or "Approved via IT Triage Governance Console", 300
            ),
        )
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@runbooks_bp.post("/contracts/<int:contract_id>/reject")
@require_role("admin", "sre", "developer")
def reject_contract_route(contract_id: int):
    payload = request.get_json(silent=True) or {}
    try:
        result = reject_contract(
            contract_id=contract_id,
            actor=sanitize_text(payload.get("actor") or "sre-oncall", 64),
            reason=sanitize_text(payload.get("reason") or "Rejected by SRE operator", 300),
        )
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404


@runbooks_bp.post("/contracts/<int:contract_id>/execute")
@require_role("admin", "sre", "developer")
def execute_contract_route(contract_id: int):
    payload = request.get_json(silent=True) or {}
    try:
        result = execute_remediation_contract(
            contract_id=contract_id,
            actor=sanitize_text(payload.get("actor") or "sre-operator", 64),
            simulate_verification_failure=bool(
                payload.get("simulate_verification_failure", False)
            ),
        )
        return jsonify(result)
    except PermissionError as exc:
        return jsonify({"error": str(exc)}), 403
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 404
