"""Genuine host, container, and Flask application metrics collector using psutil."""

from __future__ import annotations

import os
import threading
from collections import deque
from typing import Any

import psutil
import requests
from flask import current_app

from ..models import utcnow

_REQ_LOCK = threading.Lock()
_RECENT_REQUESTS: deque[tuple[float, int]] = deque(maxlen=250)
_TOTAL_REQUESTS = 0
_ERROR_5XX_COUNT = 0

# Prime psutil cpu_percent once so subsequent interval=None calls are accurate
psutil.cpu_percent(interval=None)
_SELF_PROC = psutil.Process(os.getpid())
_SELF_PROC.cpu_percent(interval=None)


def record_http_request(duration_ms: float, status_code: int) -> None:
    """Record real HTTP request latency and status code from Flask middleware."""
    global _TOTAL_REQUESTS, _ERROR_5XX_COUNT
    with _REQ_LOCK:
        _TOTAL_REQUESTS += 1
        if status_code >= 500:
            _ERROR_5XX_COUNT += 1
        _RECENT_REQUESTS.append((duration_ms, status_code))


def get_host_metrics() -> dict[str, Any]:
    """Collect genuine OS host resource metrics via psutil."""
    now = utcnow().isoformat() + "Z"
    cpu_pct = round(psutil.cpu_percent(interval=0.05), 1)
    vm = psutil.virtual_memory()
    disk_root = "C:\\" if os.name == "nt" else "/"
    disk = psutil.disk_usage(disk_root)
    net = psutil.net_io_counters()

    return {
        "available": True,
        "scope": "host_machine",
        "source": "psutil-host",
        "timestamp": now,
        "cpu_pct": cpu_pct,
        "cpu_cores": psutil.cpu_count(logical=True),
        "memory_pct": round(vm.percent, 1),
        "memory_available_mb": round(vm.available / (1024 * 1024), 1),
        "memory_total_mb": round(vm.total / (1024 * 1024), 1),
        "disk_pct": round(disk.percent, 1),
        "disk_available_gb": round(disk.free / (1024**3), 2),
        "disk_total_gb": round(disk.total / (1024**3), 2),
        "net_bytes_sent_mb": round(net.bytes_sent / (1024 * 1024), 2) if net else None,
        "net_bytes_recv_mb": round(net.bytes_recv / (1024 * 1024), 2) if net else None,
    }


def get_application_metrics() -> dict[str, Any]:
    """Collect real SENTINEL-X backend process & HTTP request middleware telemetry."""
    now = utcnow().isoformat() + "Z"
    with _REQ_LOCK:
        recent = list(_RECENT_REQUESTS)
        total = _TOTAL_REQUESTS
        err_count = _ERROR_5XX_COUNT

    avg_ms = (
        round(sum(lat for lat, _ in recent) / len(recent), 2) if recent else None
    )
    err_rate = round((err_count / total) * 100.0, 2) if total > 0 else 0.0

    mem_info = _SELF_PROC.memory_info()
    proc_cpu = round(_SELF_PROC.cpu_percent(interval=None), 1)

    return {
        "available": True,
        "scope": "application_process",
        "source": "flask-middleware+psutil-proc",
        "timestamp": now,
        "pid": _SELF_PROC.pid,
        "process_cpu_pct": proc_cpu,
        "process_memory_mb": round(mem_info.rss / (1024 * 1024), 1),
        "avg_response_time_ms": avg_ms,
        "error_rate_pct": err_rate,
        "total_requests": total,
    }


def get_container_metrics() -> dict[str, Any]:
    """Query cAdvisor or Docker Engine API when available; never fabricate values."""
    now = utcnow().isoformat() + "Z"
    cadvisor_url = ""
    try:
        cadvisor_url = current_app.config.get("CADVISOR_URL", "")
    except RuntimeError:
        cadvisor_url = os.getenv("CADVISOR_URL", "")

    if cadvisor_url:
        try:
            resp = requests.get(f"{cadvisor_url}/api/v1.3/subcontainers", timeout=1.5)
            resp.raise_for_status()
            data = resp.json()
            containers = []
            for item in data[:12]:
                name = item.get("name", "unknown")
                stats = (item.get("stats") or [])[-1:]
                mem_bytes = stats[0].get("memory", {}).get("usage") if stats else None
                containers.append(
                    {
                        "name": name,
                        "memory_mb": round(mem_bytes / (1024 * 1024), 1)
                        if mem_bytes is not None
                        else None,
                    }
                )
            return {
                "available": True,
                "scope": "docker_containers",
                "source": "cadvisor",
                "timestamp": now,
                "containers": containers,
            }
        except Exception as exc:
            return {
                "available": False,
                "scope": "docker_containers",
                "source": "cadvisor",
                "timestamp": now,
                "reason": f"cAdvisor unreachable: {exc}",
                "containers": [],
            }

    return {
        "available": False,
        "scope": "docker_containers",
        "source": "docker/cadvisor",
        "timestamp": now,
        "reason": "Container runtime / cAdvisor not configured in local host mode",
        "containers": [],
    }
