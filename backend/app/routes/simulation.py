"""Failure Impact Simulator endpoints for isolated topology preview & controlled scenarios."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from ..services.security import require_role, sanitize_text
from ..services.simulator import (
    FAILURE_MODES,
    SCENARIOS,
    preview_failure_impact,
    recover_all_services,
    reset_simulation,
    trigger_custom_simulation,
    trigger_failure_scenario,
)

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
    modes = [
        {"key": k, "label": v["label"], "severity": v["severity"], "runbook_id": v["runbook_id"]}
        for k, v in FAILURE_MODES.items()
    ]
    return jsonify({"scenarios": items, "failure_modes": modes})


@simulation_bp.post("/impact-preview")
def impact_preview():
    payload = request.get_json(silent=True) or {}
    service_slug = sanitize_text(payload.get("service_slug") or "postgres-primary", 64)
    failure_mode = sanitize_text(payload.get("failure_mode") or "database_unavailability", 64)
    try:
        return jsonify(preview_failure_impact(service_slug, failure_mode))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@simulation_bp.post("/custom")
@require_role("admin", "sre", "developer")
def run_custom_simulation():
    payload = request.get_json(silent=True) or {}
    service_slug = sanitize_text(payload.get("service_slug") or "postgres-primary", 64)
    failure_mode = sanitize_text(payload.get("failure_mode") or "database_unavailability", 64)
    auto_pipeline = bool(payload.get("auto_pipeline", False))
    try:
        return (
            jsonify(trigger_custom_simulation(service_slug, failure_mode, auto_pipeline)),
            201,
        )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@simulation_bp.post("/scenario")
@require_role("admin", "sre", "developer")
def run_scenario():
    payload = request.get_json(silent=True) or {}
    scenario_key = sanitize_text(payload.get("scenario") or "db_pool_exhaustion", 64)
    auto_pipeline = bool(payload.get("auto_pipeline", True))
    try:
        result = trigger_failure_scenario(
            scenario_key=scenario_key, auto_pipeline=auto_pipeline
        )
        return jsonify(result), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@simulation_bp.post("/reset")
@require_role("admin", "sre", "developer")
def reset_sim_route():
    return jsonify(reset_simulation())


@simulation_bp.post("/recover-all")
@require_role("admin", "sre", "developer")
def recover_all():
    return jsonify(recover_all_services())
