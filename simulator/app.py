"""Standalone Python failure-simulator microservice (Payment Core Service) with real psutil metrics."""

from __future__ import annotations

import os
import time
from collections import deque
from datetime import datetime, timezone

import psutil
from flask import Flask, Response, g, jsonify, request
from prometheus_client import CONTENT_TYPE_LATEST, Gauge, generate_latest

app = Flask(__name__)

PROC = psutil.Process(os.getpid())
PROC.cpu_percent(interval=None)

RECENT_LATENCIES: deque[float] = deque(maxlen=100)
TOTAL_REQS = 0
ERROR_REQS = 0

STATE = {
    "service_slug": os.getenv("SERVICE_SLUG", "payment-service"),
    "failure_mode": None,
    "healthy": True,
    "simulated_latency_ms": 0.0,
    "simulated_error_rate": 0.0,
}

SIM_CPU = Gauge("simulator_cpu_percent", "Simulated/process service CPU percent")
SIM_MEM = Gauge("simulator_memory_percent", "Simulated/process service memory percent")
SIM_LAT = Gauge("simulator_latency_ms", "Simulated service latency ms")
SIM_ERR = Gauge("simulator_error_rate", "Simulated service error rate percent")
SIM_UP = Gauge("simulator_up", "Simulated service availability (1=up, 0=down)")


def _collect_real_metrics() -> dict:
    mem_pct = round(PROC.memory_percent(), 2)
    mem_mb = round(PROC.memory_info().rss / (1024 * 1024), 1)
    cpu_pct = round(PROC.cpu_percent(interval=None), 2)
    disk_root = "C:\\" if os.name == "nt" else "/"
    disk_pct = round(psutil.disk_usage(disk_root).percent, 1)

    avg_lat = (
        round(sum(RECENT_LATENCIES) / len(RECENT_LATENCIES), 2)
        if RECENT_LATENCIES
        else 1.2
    )
    if STATE["simulated_latency_ms"] > 0:
        avg_lat = round(avg_lat + STATE["simulated_latency_ms"], 2)

    real_err_rate = round((ERROR_REQS / TOTAL_REQS) * 100.0, 2) if TOTAL_REQS > 0 else 0.0
    effective_err = max(real_err_rate, STATE["simulated_error_rate"])

    SIM_CPU.set(cpu_pct)
    SIM_MEM.set(mem_pct)
    SIM_LAT.set(avg_lat)
    SIM_ERR.set(effective_err)
    SIM_UP.set(1 if STATE["healthy"] else 0)

    return {
        "cpu_pct": cpu_pct,
        "memory_pct": mem_pct,
        "memory_mb": mem_mb,
        "disk_pct": disk_pct,
        "latency_ms": avg_lat,
        "error_rate": effective_err,
        "source": "psutil-process",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.before_request
def _start_timer():
    g._t0 = time.perf_counter()


@app.after_request
def _record_timer(resp):
    global TOTAL_REQS, ERROR_REQS
    if request.path != "/metrics":
        TOTAL_REQS += 1
        if resp.status_code >= 500:
            ERROR_REQS += 1
        RECENT_LATENCIES.append((time.perf_counter() - g._t0) * 1000.0)
    return resp


@app.get("/health")
def health():
    metrics = _collect_real_metrics()
    code = 200 if STATE["healthy"] else 503
    return jsonify({"status": "healthy" if STATE["healthy"] else "unhealthy", **STATE, **metrics}), code


@app.get("/metrics")
def metrics():
    _collect_real_metrics()
    return Response(generate_latest(), mimetype=CONTENT_TYPE_LATEST)


@app.post("/simulate/<string:mode>")
def simulate_failure(mode: str):
    STATE["failure_mode"] = mode
    if mode == "high_cpu":
        STATE.update({"simulated_latency_ms": 380.0, "simulated_error_rate": 1.5, "healthy": True})
    elif mode == "high_memory":
        STATE.update({"simulated_latency_ms": 620.0, "simulated_error_rate": 4.2, "healthy": True})
    elif mode in {"database_connection_failure", "service_unavailable", "container_failure"}:
        STATE.update({"simulated_latency_ms": 1200.0, "simulated_error_rate": 25.0, "healthy": False})
    elif mode == "error_spike":
        STATE.update({"simulated_latency_ms": 480.0, "simulated_error_rate": 19.5, "healthy": True})
    else:
        STATE.update({"simulated_latency_ms": 750.0, "simulated_error_rate": 6.0, "healthy": True})
    return jsonify({"simulated": mode, **_collect_real_metrics()})


@app.post("/recover")
def recover():
    STATE.update(
        {
            "failure_mode": None,
            "healthy": True,
            "simulated_latency_ms": 0.0,
            "simulated_error_rate": 0.0,
        }
    )
    return jsonify({"recovered": True, **_collect_real_metrics()})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5001")))
