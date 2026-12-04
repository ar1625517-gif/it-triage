"""Launch the local fleet of real monitored HTTP microservices for SENTINEL-X."""

from __future__ import annotations

import signal
import subprocess
import sys
import time
from pathlib import Path

NODES = [
    ("api-gateway", "Edge API Gateway", 5101),
    ("payment-api", "Payment API", 5102),
    ("auth-service", "Identity & Auth Service", 5103),
    ("order-service", "Order Processing Service", 5104),
    ("redis-cache", "Redis Session Cache", 5105),
]

NODE_SCRIPT = Path(__file__).resolve().parent / "microservice_node.py"


def main() -> None:
    procs: list[subprocess.Popen] = []
    for slug, name, port in NODES:
        proc = subprocess.Popen(
            [
                sys.executable,
                str(NODE_SCRIPT),
                "--slug",
                slug,
                "--name",
                name,
                "--port",
                str(port),
            ]
        )
        procs.append(proc)
        print(f"Started {slug} ({name}) on port {port} [pid={proc.pid}]", flush=True)

    def shutdown(*_args):
        for p in procs:
            p.terminate()
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    while True:
        time.sleep(2)
        for p in procs:
            if p.poll() is not None:
                print(f"Service process pid={p.pid} exited with code {p.returncode}", flush=True)


if __name__ == "__main__":
    main()
