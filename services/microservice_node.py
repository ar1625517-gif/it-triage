"""Reusable real microservice process with psutil telemetry, /health, and /metrics."""

from __future__ import annotations

import argparse
import os
import time
from collections import deque
from datetime import datetime, timezone

import psutil
from flask import Flask, Response, g, jsonify, request
from prometheus_client import CONTENT_TYPE_LATEST, Gauge, generate_latest


def create_node_app(slug: str, name: str) -> Flask:
    app = Flask(slug)
    proc = psutil.Process(os.getpid())
    proc.cpu_percent(interval=None)

    latencies: deque[float] = deque(maxlen=100)
    counters = {"total": 0, "errors": 0}
    state = {"healthy": True, "failure_mode": None, "extra_latency_ms": 0.0, "extra_err": 0.0}

    g_up = Gauge("sentinel_node_up", "Service availability", ["service"])
    g_cpu = Gauge("sentinel_node_cpu_percent", "Process CPU percent", ["service"])
    g_mem = Gauge("sentinel_node_memory_percent", "Process memory percent", ["service"])
    g_lat = Gauge("sentinel_node_latency_ms", "Request latency ms", ["service"])
    g_err = Gauge("sentinel_node_error_rate", "Error rate percent", ["service"])

    def collect() -> dict:
        cpu_pct = round(proc.cpu_percent(interval=None), 2)
        mem_pct = round(proc.memory_percent(), 2)
        mem_mb = round(proc.memory_info().rss / (1024 * 1024), 1)
        disk_root = "C:\\" if os.name == "nt" else "/"
        disk_pct = round(psutil.disk_usage(disk_root).percent, 1)

        avg_lat = round(sum(latencies) / len(latencies), 2) if latencies else 1.5
        avg_lat = round(avg_lat + state["extra_latency_ms"], 2)
        err_rate = (
            round((counters["errors"] / counters["total"]) * 100.0, 2)
            if counters["total"] > 0
            else 0.0
        )
        err_rate = max(err_rate, state["extra_err"])

        g_up.labels(service=slug).set(1 if state["healthy"] else 0)
        g_cpu.labels(service=slug).set(cpu_pct)
        g_mem.labels(service=slug).set(mem_pct)
        g_lat.labels(service=slug).set(avg_lat)
        g_err.labels(service=slug).set(err_rate)

        return {
            "service_slug": slug,
            "service_name": name,
            "pid": proc.pid,
            "healthy": state["healthy"],
            "failure_mode": state["failure_mode"],
            "cpu_pct": cpu_pct,
            "memory_pct": mem_pct,
            "memory_mb": mem_mb,
            "disk_pct": disk_pct,
            "latency_ms": avg_lat,
            "error_rate": err_rate,
            "source": "psutil-process",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @app.before_request
    def _before():
        g._t0 = time.perf_counter()

    @app.after_request
    def _after(resp):
        if request.path != "/metrics":
            counters["total"] += 1
            if resp.status_code >= 500:
                counters["errors"] += 1
            latencies.append((time.perf_counter() - g._t0) * 1000.0)
        return resp

    @app.get("/health")
    def health():
        data = collect()
        return jsonify({"status": "healthy" if state["healthy"] else "unhealthy", **data}), (
            200 if state["healthy"] else 503
        )

    @app.get("/metrics")
    def metrics():
        collect()
        return Response(generate_latest(), mimetype=CONTENT_TYPE_LATEST)

    @app.post("/simulate/<string:mode>")
    def simulate(mode: str):
        state["failure_mode"] = mode
        if mode in {"service_unavailable", "container_failure", "database_connection_failure"}:
            state.update({"healthy": False, "extra_latency_ms": 950.0, "extra_err": 22.0})
        elif mode == "api_latency":
            state.update({"healthy": True, "extra_latency_ms": 780.0, "extra_err": 2.0})
        elif mode == "error_spike":
            state.update({"healthy": True, "extra_latency_ms": 220.0, "extra_err": 18.0})
        else:
            state.update({"healthy": True, "extra_latency_ms": 180.0, "extra_err": 3.0})
        return jsonify(collect())

    @app.post("/recover")
    def recover():
        state.update({"healthy": True, "failure_mode": None, "extra_latency_ms": 0.0, "extra_err": 0.0})
        return jsonify({"recovered": True, **collect()})

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--slug", default=os.getenv("SERVICE_SLUG", "api-gateway"))
    parser.add_argument("--name", default=os.getenv("SERVICE_NAME", "Edge API Gateway"))
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT", "5101")))
    args = parser.parse_args()
    node_app = create_node_app(args.slug, args.name)
    node_app.run(host="0.0.0.0", port=args.port, debug=False)
