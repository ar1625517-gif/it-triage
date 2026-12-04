"""Context-aware AI Incident Copilot grounded in live incidents, logs, memory & runbooks."""

from __future__ import annotations

import json
import logging
from typing import Any

import requests
from flask import current_app

from ..extensions import db
from ..models import Incident, LogEntry, RemediationContract, Runbook, Service
from .rag_memory import retrieve_similar_incidents

logger = logging.getLogger("it_triage.copilot")


def _build_copilot_context(incident_id: int | None = None) -> dict[str, Any]:
    incident = db.session.get(Incident, incident_id) if incident_id else None
    if not incident:
        incident = (
            Incident.query.filter(Incident.status != "resolved")
            .order_by(Incident.created_at.desc())
            .first()
            or Incident.query.order_by(Incident.created_at.desc()).first()
        )

    services = Service.query.order_by(Service.id.asc()).all()
    runbooks = Runbook.query.order_by(Runbook.runbook_id.asc()).all()

    inc_data = incident.to_dict(include_details=True) if incident else None
    logs = []
    if incident and incident.primary_service_id:
        logs = [
            l.to_dict()
            for l in LogEntry.query.filter_by(service_id=incident.primary_service_id)
            .order_by(LogEntry.timestamp.desc())
            .limit(8)
            .all()
        ]

    memories = []
    if incident:
        memories = retrieve_similar_incidents(
            f"{incident.title} {incident.root_cause_summary or ''}", top_k=3
        )

    latest_contract = (
        RemediationContract.query.order_by(RemediationContract.created_at.desc()).first()
    )

    return {
        "incident": inc_data,
        "services": [s.to_dict() for s in services],
        "logs": logs,
        "similar_memories": memories,
        "runbooks": [
            {"runbook_id": r.runbook_id, "name": r.name, "risk_level": r.risk_level}
            for r in runbooks
        ],
        "latest_contract": latest_contract.to_dict() if latest_contract else None,
    }


def _deterministic_copilot_reply(question: str, ctx: dict[str, Any]) -> dict[str, Any]:
    q = question.lower().strip()
    inc = ctx.get("incident")
    memories = ctx.get("similar_memories") or []
    latest_contract = ctx.get("latest_contract")
    services = ctx.get("services") or []
    references: list[str] = []

    if not inc:
        unhealthy = [s["name"] for s in services if s["status"] != "healthy"]
        return {
            "answer": (
                "No incidents are currently recorded in the database. "
                + (
                    f"However, the following monitored services are non-healthy: {', '.join(unhealthy)}."
                    if unhealthy
                    else "All 7 monitored services are currently healthy."
                )
            ),
            "mode": "deterministic-grounded",
            "uncertainty": "low",
            "references": [],
        }

    references.append(inc["code"])
    prob = inc.get("probable_cause") or {}
    evidence = inc.get("confirmed_evidence") or []
    affected = inc.get("affected_services") or []
    rec_rb = prob.get("recommended_runbook_id")
    conf = inc.get("confidence_score")
    conf_str = f"{int(conf * 100)}%" if conf is not None else "unknown"

    if any(k in q for k in ["why", "root cause", "which service", "cause"]):
        if not inc.get("root_cause_summary"):
            answer = (
                f"Incident {inc['code']} ({inc['title']}) has not been investigated yet. "
                f"Affected service(s): {', '.join(affected) or 'unknown'}. "
                "Run AI Investigation in Root Cause Explorer to collect telemetry and log evidence."
            )
            uncertainty = "high"
        else:
            ev_lines = "; ".join(e["detail"] for e in evidence[:3]) or "No confirmed anomalies logged"
            answer = (
                f"For {inc['code']}, the probable root cause is **{inc['root_cause_summary']}** "
                f"on `{inc.get('primary_service_name') or 'unknown'}` (confidence: {conf_str}, status: {prob.get('verification_status', 'probable_unverified')}). "
                f"Supporting evidence: {ev_lines}."
            )
            uncertainty = "medium" if prob.get("verification_status") != "verified_by_remediation" else "low"

    elif any(k in q for k in ["evidence", "support", "proof", "logs"]):
        if not evidence:
            answer = (
                f"No confirmed telemetry or log evidence has been attached to {inc['code']} yet. "
                "Uncertainty remains high until investigation probes complete."
            )
            uncertainty = "high"
        else:
            bullets = "\n".join(f"- [{e['type']}] {e['service']}: {e['detail']}" for e in evidence[:5])
            answer = f"Confirmed evidence for {inc['code']}:\n{bullets}"
            uncertainty = "low"

    elif any(k in q for k in ["affected", "impact", "downstream", "blast"]):
        answer = (
            f"Incident {inc['code']} impacts {len(affected)} service(s): "
            f"{', '.join(affected) if affected else 'none recorded'}. "
            f"Primary root candidate: {inc.get('primary_service_name') or 'pending'}."
        )
        uncertainty = "low"

    elif any(k in q for k in ["runbook", "fix", "remediat", "action"]):
        if rec_rb:
            references.append(rec_rb)
            answer = (
                f"Recommended runbook for {inc['code']} is **{rec_rb}** "
                f"(targeting {inc.get('primary_service_name') or 'affected service'}). "
                "Medium/High/Critical risk actions require human authorization in Remediation & Approvals."
            )
            uncertainty = "low"
        else:
            answer = (
                f"No runbook has been recommended for {inc['code']} yet because RCA is pending or inconclusive."
            )
            uncertainty = "high"

    elif any(k in q for k in ["similar", "before", "history", "memory", "past"]):
        if not memories:
            answer = f"No similar historical incidents were found in Incident Memory for {inc['code']}."
            uncertainty = "medium"
        else:
            top = memories[0]
            references.append(top["incident_code"])
            answer = (
                f"Closest historical match: **{top['incident_code']}** — {top['title']} "
                f"({int(top['similarity_score']*100)}% similarity). Resolved via `{top['resolution_runbook_id']}`: "
                f"{top['lessons_learned']}"
            )
            uncertainty = "low"

    elif any(k in q for k in ["previous", "last remediation", "successful", "contract"]):
        if not latest_contract:
            answer = "No remediation contracts have been executed yet."
            uncertainty = "medium"
        else:
            references.append(latest_contract["contract_code"])
            verified = (latest_contract.get("verification_result") or {}).get("verified")
            answer = (
                f"Latest contract **{latest_contract['contract_code']}** ({latest_contract['runbook_code']} on {latest_contract['incident_code']}) "
                f"has approval_status=`{latest_contract['approval_status']}`, execution_status=`{latest_contract['execution_status']}`, "
                f"verified={verified}."
            )
            uncertainty = "low"

    elif any(k in q for k in ["next", "investigate", "step"]):
        steps = inc.get("recommended_steps") or [
            "Inspect confirmed error logs and service health endpoints",
            "Verify upstream dependency latency and recent deployments",
        ]
        answer = f"Recommended next steps for {inc['code']}:\n" + "\n".join(
            f"- {s}" for s in steps
        )
        uncertainty = "medium"

    else:
        answer = (
            f"Summary for {inc['code']} ({inc['severity']} / {inc['lifecycle_stage']}): "
            f"{inc['title']}. Probable cause: {inc.get('root_cause_summary') or 'Pending RCA'} "
            f"(confidence: {conf_str}). Affected: {', '.join(affected) or '—'}. "
            f"Recommended runbook: {rec_rb or 'Pending'}."
        )
        uncertainty = "medium"

    return {
        "answer": answer,
        "mode": "deterministic-grounded",
        "uncertainty": uncertainty,
        "references": references,
        "incident_code": inc["code"],
    }


def ask_copilot(question: str, incident_id: int | None = None) -> dict[str, Any]:
    """Answer an SRE question grounded strictly in live incident, metric, log & memory data."""
    if not question or not question.strip():
        raise ValueError("Question cannot be empty.")

    ctx = _build_copilot_context(incident_id=incident_id)
    api_key = current_app.config.get("LLM_API_KEY", "")
    if not api_key:
        return _deterministic_copilot_reply(question, ctx)

    base_url = current_app.config.get("LLM_BASE_URL", "https://api.openai.com/v1")
    model = current_app.config.get("LLM_MODEL", "gpt-4o-mini")

    try:
        resp = requests.post(
            f"{base_url}/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": model,
                "temperature": 0.2,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You are IT Triage AI Incident Copilot. Answer concisely using ONLY the provided JSON context. "
                            "Cite incident codes, runbook IDs, and concrete metrics/logs. State uncertainty clearly if evidence is missing. "
                            "Never fabricate telemetry or incident history."
                        ),
                    },
                    {
                        "role": "user",
                        "content": json.dumps({"question": question, "context": ctx}),
                    },
                ],
            },
            timeout=12,
        )
        resp.raise_for_status()
        text = resp.json()["choices"][0]["message"]["content"]
        return {
            "answer": text,
            "mode": f"llm:{model}",
            "uncertainty": "context-grounded",
            "references": [ctx["incident"]["code"]] if ctx.get("incident") else [],
            "incident_code": ctx["incident"]["code"] if ctx.get("incident") else None,
        }
    except Exception as exc:
        logger.warning("Copilot LLM call failed; falling back cleanly: %s", exc)
        fallback = _deterministic_copilot_reply(question, ctx)
        fallback["fallback_reason"] = "LLM unavailable; used deterministic grounded engine"
        return fallback
