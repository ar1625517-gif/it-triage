"""Tests for Root-Cause Investigation Engine and RAG Memory retrieval."""

from __future__ import annotations

from app.models import Service
from app.services.correlation import ingest_alert
from app.services.investigation_engine import investigate_incident
from app.services.rag_memory import retrieve_relevant_runbooks, retrieve_similar_incidents


def test_rag_retrieves_similar_incident_and_runbook(app):
    memories = retrieve_similar_incidents(
        "PostgreSQL connection slots exhausted payment 503", top_k=2
    )
    assert len(memories) >= 1
    assert any(m["resolution_runbook_id"] == "RB-005" for m in memories)

    runbooks = retrieve_relevant_runbooks(
        "disk volume full enospc /var/log", incident_types=["disk_exhaustion"], top_k=2
    )
    assert runbooks[0]["runbook_id"] == "RB-004"


def test_investigation_distinguishes_confirmed_evidence_from_probable_cause(app):
    svc = Service.query.filter_by(slug="auth-service").first()
    svc.status = "degraded"
    svc.cpu_pct = 94.5
    svc.active_failure_mode = "high_cpu"

    res = ingest_alert(
        {
            "source": "Prometheus",
            "service_slug": "auth-service",
            "severity": "P2",
            "alert_type": "high_cpu",
            "title": "Auth Service CPU Critical",
        }
    )
    out = investigate_incident(res["incident_id"])
    inv = out["investigation"]

    assert inv["engine_mode"] == "deterministic-graph-rag"
    assert len(inv["confirmed_evidence"]) >= 1
    assert inv["probable_cause"]["verification_status"] == "probable_unverified"
    assert inv["probable_cause"]["recommended_runbook_id"] == "RB-002"
    assert 0.5 <= inv["probable_cause"]["confidence_score"] <= 0.95
    assert isinstance(inv["alternative_hypotheses"], list)
