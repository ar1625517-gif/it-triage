"""Historical Incident Memory & Operational Reliability Analytics."""

from __future__ import annotations

from collections import Counter, defaultdict
from typing import Any

from ..models import Alert, Incident, IncidentMemory, RemediationContract, Service


def compute_operational_analytics() -> dict[str, Any]:
    """Compute MTTD, MTTR, incident frequency, recurring failures, and remediation rates from DB."""
    incidents = Incident.query.order_by(Incident.created_at.asc()).all()
    contracts = RemediationContract.query.all()
    services = Service.query.all()
    memories = IncidentMemory.query.all()

    real_incidents = [i for i in incidents if not i.is_simulated]
    sim_incidents = [i for i in incidents if i.is_simulated]

    # MTTD: delta between earliest alert first_seen_at and incident detected_at/created_at
    mttd_samples: list[float] = []
    for inc in incidents:
        if inc.alerts:
            earliest_alert = min(a.first_seen_at for a in inc.alerts)
            det = inc.detected_at or inc.created_at
            delta = max(0.0, (det - earliest_alert).total_seconds())
            mttd_samples.append(delta)
    mttd_seconds = round(sum(mttd_samples) / len(mttd_samples), 2) if mttd_samples else 0.0

    # MTTR: resolved incidents
    mttr_vals = [i.mttr_seconds for i in incidents if i.status == "resolved" and i.mttr_seconds is not None]
    mttr_seconds = round(sum(mttr_vals) / len(mttr_vals), 1) if mttr_vals else 0.0

    # Remediation success / failure rates
    completed = [
        c for c in contracts if c.execution_status in {"succeeded", "failed", "rolled_back"}
    ]
    succeeded = sum(1 for c in completed if c.execution_status == "succeeded")
    failed = len(completed) - succeeded
    success_rate = round((succeeded / len(completed)) * 100.0, 1) if completed else 100.0
    failure_rate = round((failed / len(completed)) * 100.0, 1) if completed else 0.0

    # Most affected services
    svc_counter: Counter[str] = Counter()
    for inc in incidents:
        for slug in inc.affected_services_json or []:
            svc_counter[slug] += 1
    most_affected = [
        {"service": slug, "incident_count": count}
        for slug, count in svc_counter.most_common(5)
    ]

    # Recurring failures (by root cause or title)
    cause_counter: Counter[str] = Counter()
    for inc in incidents:
        key = inc.root_cause_summary or inc.title
        cause_counter[key] += 1
    recurring_failures = [
        {"pattern": pattern, "occurrences": count}
        for pattern, count in cause_counter.most_common(5)
    ]

    # Incident frequency by hour bucket
    freq_map: dict[str, int] = defaultdict(int)
    for inc in incidents:
        freq_map[inc.created_at.strftime("%m-%d %H:00")] += 1
    incident_frequency = [{"period": k, "count": v} for k, v in sorted(freq_map.items())]

    # Live service availability
    total_svc = len(services)
    healthy_svc = sum(1 for s in services if s.status == "healthy")
    availability_pct = round((healthy_svc / total_svc) * 100.0, 1) if total_svc else 0.0

    return {
        "mttd_seconds": mttd_seconds,
        "mttr_seconds": mttr_seconds,
        "total_incidents": len(incidents),
        "real_incident_count": len(real_incidents),
        "simulated_incident_count": len(sim_incidents),
        "memory_count": len(memories),
        "successful_remediation_rate_pct": success_rate,
        "failed_remediation_rate_pct": failure_rate,
        "total_completed_remediations": len(completed),
        "service_availability_pct": availability_pct,
        "most_affected_services": most_affected,
        "recurring_failures": recurring_failures,
        "incident_frequency": incident_frequency,
        "data_transparency_note": (
            f"Computed from {len(incidents)} stored incident record(s) "
            f"({len(real_incidents)} monitoring/webhook, {len(sim_incidents)} labeled simulation)."
        ),
    }
