"""Failure Simulation Lab endpoints for live cascading incident demos & testing."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from ..services.simulator import SCENARIOS, recover_all_services, trigger_failure_scenario

simulation_bp = Blueprint("simulation", __name__, url_prefix="/api/simulate")


@simulation_bp.get("/scenarios")
def list_scenarios():
    items = [
        {
            "key": k,
            "name": v["name"],
            "root_service": v["root_service"],
            "severity": v["severity"],
            "alert_type": v["alert_type"],
            "description": v["description"],
        }
        for k, v in SCENARIOS.items()
    ]
    return jsonify({"scenarios": items})


@simulation_bp.post("/scenario")
def run_scenario():
    payload = request.get_json(silent=True) or {}
    scenario_key = payload.get("scenario", "db_pool_exhaustion")
    auto_pipeline = bool(payload.get("auto_pipeline", True))
    try:
        result = trigger_failure_scenario(
            scenario_key=scenario_key, auto_pipeline=auto_pipeline
        )
        return jsonify(result), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@simulation_bp.post("/recover-all")
def recover_all():
    return jsonify(recover_all_services())
