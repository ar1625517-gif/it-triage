"""Historical Incident Memory, semantic RAG search, analytics, and audit trail."""

from __future__ import annotations

from flask import Blueprint, jsonify, request

from ..models import AuditEvent, IncidentMemory
from ..services.analytics import compute_operational_analytics
from ..services.rag_memory import retrieve_similar_incidents

memory_bp = Blueprint("memory", __name__, url_prefix="/api")


@memory_bp.get("/memory")
def list_memories():
    memories = IncidentMemory.query.order_by(IncidentMemory.created_at.desc()).all()
    return jsonify({"memories": [m.to_dict() for m in memories]})


@memory_bp.get("/memory/search")
def search_memories():
    q = (request.args.get("q") or "").strip()
    if not q:
        memories = IncidentMemory.query.order_by(IncidentMemory.created_at.desc()).all()
        return jsonify({"results": [m.to_dict() for m in memories]})
    results = retrieve_similar_incidents(q, top_k=5)
    return jsonify({"results": results})


@memory_bp.get("/memory/analytics")
def get_memory_analytics():
    return jsonify(compute_operational_analytics())


@memory_bp.get("/audit")
def list_audit_events():
    limit = min(200, int(request.args.get("limit", 60)))
    events = AuditEvent.query.order_by(AuditEvent.timestamp.desc()).limit(limit).all()
    return jsonify({"events": [e.to_dict() for e in events]})
