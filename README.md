# IT Triage
### Autonomous IT Incident Triage & Runbook Execution Agent
> *HYPERION 2026 | Problem Statement 2.1*

IT Triage monitors live services, collects real host & process telemetry via `psutil` and Prometheus exporters, correlates incoming Alertmanager alerts, performs graph- and RAG-assisted root-cause analysis, gates risky actions behind Remediation Contracts, and verifies recovery automatically.

---

## Core Architecture

1. **Real Telemetry & Health Probing:**
   - **Host Scope (`psutil`):** Live CPU %, memory %, available/total RAM, disk usage/free GB, and network I/O counters.
   - **Service Scope (7 Monitored Services):** Independent HTTP microservices (`api-gateway:5101`, `payment-api:5102`, `auth-service:5103`, `payment-service:5001`, `order-service:5104`, `redis-cache:5105`) + `postgres-primary` DB connectivity probe (`SELECT 1`), each reporting real `psutil.Process` metrics on `/health` and `/metrics`. Stopping a service immediately marks it `STOPPED` (`N/A` metrics) and triggers an incident; restarting it auto-resolves the outage alert.
   - **Container Scope (`cAdvisor`):** Live container metrics in Docker mode, or explicit `N/A` locally when Docker/cAdvisor is absent.
2. **Prometheus & Alertmanager Integration:**
   - Real scrape jobs for all 7 services + `cadvisor` in `monitoring/prometheus/prometheus.yml`.
   - 7 alert rules in `monitoring/prometheus/alert_rules.yml` (High CPU, High Memory, High Disk, Service Unavailable, API Latency, High Error Rate, DB Connectivity Failure).
   - Alertmanager webhook receiver at `POST /api/alerts/webhook` handling both `firing` and `resolved` notifications with fingerprint deduplication and idempotent incident creation.
   - Live connectivity verification page (`/api/integrations/status`).
3. **Root Cause Explorer, Runbooks, Remediation Contracts & Memory:**
   - Multi-stage RCA engine with React Flow dependency graph, separating Confirmed Evidence, Probable Cause (unverified until remediation passes), Possible Contributing Factors, and Alternative Hypotheses.
   - 8 predefined SRE runbooks (`RB-001`–`RB-008`), risk-scored Remediation Contracts with human approval gates, post-execution verification + rollback/escalation, and RAG Incident Memory learning.

---

## Quick Start (Local)

1. **Backend:** `cd backend && .\.venv\Scripts\python.exe wsgi.py` (`http://127.0.0.1:5000`)
2. **Payment Service Simulator:** `cd simulator && ..\backend\.venv\Scripts\python.exe app.py` (`http://127.0.0.1:5001`)
3. **Microservice Fleet (5 Services):** `cd services && ..\backend\.venv\Scripts\python.exe fleet_runner.py` (ports `5101`–`5105`)
4. **Frontend:** `cd frontend && npm run dev` (`http://localhost:5173`)

---

## Full Stack with Docker Compose

```bash
docker compose up --build
```
- **IT Triage Dashboard:** http://localhost:3000
- **Backend API:** http://localhost:5000
- **Prometheus:** http://localhost:9090
- **Alertmanager:** http://localhost:9093
- **Grafana:** http://localhost:3001 (`admin` / `admin`)
