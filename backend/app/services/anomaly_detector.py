"""Statistical anomaly detection & threshold monitoring over historical service metrics."""

from __future__ import annotations

import math
from typing import Any

import requests
from flask import current_app

from ..models import MetricSample, Service, utcnow

THRESHOLDS: dict[str, tuple[float, str, str]] = {
    "cpu_pct": (85.0, "High CPU utilization", "Inspect hot worker threads & scale replicas (RB-002)"),
    "memory_pct": (85.0, "High memory utilization", "Check heap growth & evict stale caches (RB-003)"),
    "latency_ms": (500.0, "Elevated API latency", "Trace slow downstream RPC hops (RB-006)"),
    "error_rate": (5.0, "Elevated HTTP error rate", "Inspect 5xx stack traces & recent deployments (RB-007)"),
}


def _check_prometheus_live() -> bool:
    prom_url = current_app.config.get("PROMETHEUS_URL", "")
    if not prom_url:
        return False
    try:
        resp = requests.get(f"{prom_url}/api/v1/status/runtimeinfo", timeout=0.8)
        return resp.status_code == 200
    except Exception:
        return False


def detect_metric_anomalies(
    window_samples: int = 20, z_threshold: float = 2.0
) -> dict[str, Any]:
    """Compute rolling baseline (mean, std_dev), z-score, rate-of-change, and threshold breaches."""
    now = utcnow().isoformat() + "Z"
    prom_live = _check_prometheus_live()
    services = Service.query.order_by(Service.id.asc()).all()

    anomalies: list[dict[str, Any]] = []
    summaries: list[dict[str, Any]] = []

    for svc in services:
        samples = (
            MetricSample.query.filter_by(service_id=svc.id)
            .order_by(MetricSample.timestamp.desc())
            .limit(window_samples)
            .all()
        )
        samples = list(reversed(samples))

        svc_source = (
            "prometheus+health-probe"
            if prom_live
            else (svc.metric_source or "health-probe-history")
        )

        for field, (thresh, label, rec) in THRESHOLDS.items():
            curr_val = getattr(svc, field, None)
            if curr_val is None:
                continue

            hist_vals = [
                getattr(s, field) for s in samples[:-1] if getattr(s, field) is not None
            ]
            mean = (
                sum(hist_vals) / len(hist_vals) if hist_vals else curr_val
            )
            variance = (
                sum((x - mean) ** 2 for x in hist_vals) / len(hist_vals)
                if len(hist_vals) >= 2
                else 0.0
            )
            std_dev = math.sqrt(variance)
            prev_val = hist_vals[-1] if hist_vals else curr_val
            rate_of_change_pct = (
                ((curr_val - prev_val) / max(prev_val, 1.0)) * 100.0
                if hist_vals
                else 0.0
            )
            z_score = (
                (curr_val - mean) / std_dev
                if std_dev >= 0.25
                else (3.0 if abs(curr_val - mean) > (thresh * 0.25) else 0.0)
            )

            is_threshold = curr_val >= thresh
            is_stat_anomaly = len(hist_vals) >= 4 and (
                z_score >= z_threshold or rate_of_change_pct >= 75.0
            )

            if is_threshold or is_stat_anomaly:
                if is_threshold and is_stat_anomaly:
                    kind = "threshold_and_statistical"
                    severity = "P1" if curr_val >= thresh * 1.15 else "P2"
                elif is_threshold:
                    kind = "threshold_breach"
                    severity = "P2"
                else:
                    kind = "statistical_anomaly"
                    severity = "P3"

                anomalies.append(
                    {
                        "service_slug": svc.slug,
                        "service_name": svc.name,
                        "metric": field,
                        "label": label,
                        "detection_kind": kind,
                        "anomaly_severity": severity,
                        "current_value": round(curr_val, 2),
                        "threshold_value": thresh,
                        "historical_baseline": {
                            "mean": round(mean, 2),
                            "std_dev": round(std_dev, 2),
                            "sample_count": len(hist_vals),
                        },
                        "z_score": round(z_score, 2),
                        "rate_of_change_pct": round(rate_of_change_pct, 1),
                        "detection_timestamp": now,
                        "monitoring_source": svc_source,
                        "recommended_investigation": rec,
                    }
                )

        summaries.append(
            {
                "service_slug": svc.slug,
                "service_name": svc.name,
                "status": svc.status,
                "sample_count": len(samples),
                "monitoring_source": svc_source,
            }
        )

    return {
        "generated_at": now,
        "prometheus_live": prom_live,
        "note": (
            "Distinguishes static threshold breaches from statistical deviations (rolling mean, std dev, z-score >= 2.0, rate-of-change). "
            "Statistical anomaly detection flags abnormal shifts; it does not claim deterministic future failure prediction."
        ),
        "anomaly_count": len(anomalies),
        "anomalies": anomalies,
        "service_baselines": summaries,
    }
