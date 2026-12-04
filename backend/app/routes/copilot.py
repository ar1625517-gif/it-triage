"""AI Incident Copilot endpoint grounded in live incidents, logs & RAG memory."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from ..services.copilot import ask_copilot
from ..services.security import sanitize_text

copilot_bp = Blueprint("copilot", __name__, url_prefix="/api/copilot")


@copilot_bp.post("/ask")
def copilot_ask():
    payload = request.get_json(silent=True) or {}
    question = sanitize_text(payload.get("question"), max_len=1000)
    incident_id = payload.get("incident_id")
    if not question:
        return jsonify({"error": "Field 'question' is required"}), 400
    try:
        result = ask_copilot(question=question, incident_id=incident_id)
        return jsonify(result)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
