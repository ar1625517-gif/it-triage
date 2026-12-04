"""Semantic similarity & RAG engine for Runbooks and Historical Incident Memory."""

from __future__ import annotations

import hashlib
import math
import re
from typing import Any

from ..extensions import db
from ..models import Incident, IncidentMemory, Runbook, utcnow

EMBEDDING_DIM = 96
TOKEN_RE = re.compile(r"[a-z0-9_]+")


def compute_text_embedding(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Compute a deterministic L2-normalized bag-of-words + character-trigram hash embedding."""
    if not text:
        return [0.0] * dim

    vector = [0.0] * dim
    tokens = TOKEN_RE.findall(text.lower())

    for token in tokens:
        idx = int(hashlib.md5(token.encode("utf-8")).hexdigest()[:8], 16) % dim
        vector[idx] += 2.0
        # Add character trigrams for fuzzy resilience (e.g., latency vs latencies)
        if len(token) >= 3:
            for i in range(len(token) - 2):
                tri = token[i : i + 3]
                t_idx = int(hashlib.md5(tri.encode("utf-8")).hexdigest()[:8], 16) % dim
                vector[t_idx] += 0.5

    norm = math.sqrt(sum(v * v for v in vector))
    if norm > 0:
        vector = [round(v / norm, 6) for v in vector]
    return vector


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    """Compute cosine similarity between two equal-length vectors."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return 0.0
    return max(0.0, min(1.0, dot / (norm_a * norm_b)))


def retrieve_similar_incidents(query_text: str, top_k: int = 3) -> list[dict[str, Any]]:
    """Retrieve historical incidents ranked by semantic similarity and effectiveness."""
    query_vec = compute_text_embedding(query_text)
    memories = IncidentMemory.query.all()
    scored: list[tuple[float, IncidentMemory]] = []

    for mem in memories:
        emb = mem.embedding_json
        if not emb:
            emb = compute_text_embedding(
                f"{mem.title} {mem.service_slug} {mem.symptom_signature} {mem.root_cause}"
            )
            mem.embedding_json = emb
        sim = cosine_similarity(query_vec, emb)
        # Weight by historical effectiveness so proven resolutions rank higher
        rank_score = sim * (0.75 + 0.25 * mem.effectiveness_score)
        scored.append((rank_score, mem))

    scored.sort(key=lambda item: item[0], reverse=True)
    results = []
    for score, mem in scored[:top_k]:
        payload = mem.to_dict()
        payload["similarity_score"] = round(score, 3)
        results.append(payload)
    return results


def retrieve_relevant_runbooks(
    query_text: str, incident_types: list[str] | None = None, top_k: int = 3
) -> list[dict[str, Any]]:
    """Rank runbooks using incident type matching, semantic similarity, and past success rate."""
    query_vec = compute_text_embedding(query_text)
    incident_types_lower = {t.lower() for t in (incident_types or [])}
    runbooks = Runbook.query.all()
    ranked: list[tuple[float, Runbook]] = []

    for rb in runbooks:
        rb_text = (
            f"{rb.runbook_id} {rb.name} {rb.description} "
            f"{' '.join(rb.incident_types_json or [])}"
        )
        sim = cosine_similarity(query_vec, compute_text_embedding(rb_text))

        rb_types = {t.lower() for t in (rb.incident_types_json or [])}
        type_overlap = len(incident_types_lower & rb_types)
        type_boost = 0.45 if type_overlap > 0 else 0.0

        # Subtle learning boost from historical success rate
        history_boost = (rb.success_rate / 100.0) * 0.15
        total_score = min(0.99, sim * 0.5 + type_boost + history_boost)
        ranked.append((total_score, rb))

    ranked.sort(key=lambda item: item[0], reverse=True)
    results = []
    for score, rb in ranked[:top_k]:
        data = rb.to_dict()
        data["match_score"] = round(score, 3)
        results.append(data)
    return results


def learn_from_remediation(
    incident: Incident,
    runbook: Runbook,
    succeeded: bool,
    lessons_learned: str,
    remediation_actions: list[str] | None = None,
    approval_details: dict[str, Any] | None = None,
) -> IncidentMemory:
    """Persist new incident memory and update runbook historical effectiveness."""
    if succeeded:
        runbook.success_count += 1
        effectiveness = 0.94
        outcome = "success"
    else:
        runbook.failure_count += 1
        effectiveness = 0.28
        outcome = "failure"
    runbook.last_executed_at = utcnow()

    service_slug = (
        incident.primary_service.slug if incident.primary_service else "unknown-service"
    )
    symptom_sig = " | ".join(
        sorted({a.alert_type for a in incident.alerts})
    ) or incident.title
    root_cause = incident.root_cause_summary or incident.title

    memory_text = f"{incident.title} {service_slug} {symptom_sig} {root_cause} {lessons_learned}"
    memory = IncidentMemory(
        incident_id=incident.id,
        incident_code=incident.code,
        title=incident.title,
        service_slug=service_slug,
        affected_services_json=incident.affected_services_json or [service_slug],
        symptom_signature=symptom_sig,
        root_cause=root_cause,
        supporting_evidence_json=incident.confirmed_evidence_json or [],
        resolution_runbook_id=runbook.runbook_id,
        remediation_actions_json=remediation_actions or list(runbook.remediation_steps_json or []),
        approval_details_json=approval_details or {},
        outcome=outcome,
        effectiveness_score=effectiveness,
        recovery_duration_sec=incident.mttr_seconds,
        lessons_learned=lessons_learned,
        is_simulated=incident.is_simulated,
        embedding_json=compute_text_embedding(memory_text),
    )
    db.session.add(memory)
    db.session.flush()
    return memory
