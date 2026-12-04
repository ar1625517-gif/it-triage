# IT Triage — Project Documentation
**HYPERION 2026 | Problem Statement 2.1: Autonomous IT Incident Triage & Runbook Execution Agent**

> *Don't just detect incidents. Understand, investigate, repair, verify, and prevent them.*

---

## 1. Architecture Overview

IT Triage automates the end-to-end IT incident lifecycle across monitoring, triage, root-cause investigation, governed remediation, verification, and historical learning:

1. **Real Telemetry & Service Probing (`backend/app/services/system_metrics.py`, `backend/app/services/telemetry.py`):**
   - **Host Scope (`psutil`):** Measures real OS CPU %, memory %, available/total RAM, disk %, free disk GB, and network TX/RX counters.
   - **Application Scope:** Tracks real Flask HTTP request latency and 5xx error rates via middleware (`record_http_request`) plus backend process `psutil.Process` stats.
   - **Container Scope:** Queries cAdvisor (`CADVISOR_URL`) when running in Docker; returns `available: false` (`N/A`) when unavailable.
   - **7 Monitored Services:** Actively probes `api-gateway` (`5101`), `payment-api` (`5102`), `auth-service` (`5103`), `payment-service` (`5001`), `order-service` (`5104`), `redis-cache` (`5105`), and `postgres-primary` (`SELECT 1` DB probe). Unreachable services immediately flip to `STOPPED` (`N/A` metrics) and raise an incident; restarting them auto-resolves the outage alert.
2. **Alert Ingestion & Correlation (`backend/app/services/correlation.py`):**
   - Receives Prometheus Alertmanager v4 webhooks (`POST /api/alerts/webhook`) and direct alerts (`POST /api/alerts`).
   - Validates payloads, deduplicates repeat alerts by fingerprint, correlates cascading upstream/downstream alerts via `ServiceDependency`, supports alert acknowledgement (`POST /api/alerts/<id>/acknowledge`), and resolves alerts/incidents when `status: "resolved"` arrives.
3. **Root-Cause Explorer (`backend/app/services/investigation_engine.py`):**
   - Inspects telemetry anomalies, application/system logs, deployment diffs, dependency topology, and RAG memory (`backend/app/services/rag_memory.py`).
   - Uses `LLM_API_KEY` when configured and falls back cleanly to the deterministic graph+RAG engine when unset.
   - Strictly separates `confirmed_evidence`, `probable_cause` (`probable_unverified` until verified), `possible_contributing_factors`, and `alternative_hypotheses`.
4. **Runbooks, Remediation Contracts & Learning (`backend/app/services/runbook_engine.py`):**
   - Provides 8 predefined runbooks (`RB-001` through `RB-008`) with preconditions, diagnostic steps, remediation steps, verification checks, and rollback steps.
   - Evaluates quantitative risk scores (`0–100`) and blast radius to create a `RemediationContract`. Medium/High/Critical actions require human approval (`POST /api/contracts/<id>/approve` or `/reject`); failed verification triggers rollback and escalation, and outcomes feed into `IncidentMemory`.

---

## 2. Repository Layout

- `backend/` — Flask + SQLAlchemy + Alembic + SocketIO + Prometheus `/metrics` API and Pytest suites
- `frontend/` — React + Vite + Tailwind CSS + Recharts + React Flow (`@xyflow/react`) SRE Command Center
- `services/` — `microservice_node.py` & `fleet_runner.py` (5 live HTTP microservices on ports `5101`–`5105`)
- `simulator/` — `app.py` (`payment-service` on port `5001` with injectable failure modes)
- `monitoring/` — Prometheus scrape targets & 7 alert rules, Alertmanager webhook config, Grafana datasource & dashboard
- `docker-compose.yml` — Full containerized stack (PostgreSQL, 6 microservices, backend, frontend, cAdvisor, Prometheus, Alertmanager, Grafana)

---

## 3. Running Locally

```powershell
# 1. Start the 5-service fleet (ports 5101-5105)
cd services
..\backend\.venv\Scripts\python.exe fleet_runner.py

# 2. Start the payment-service simulator (port 5001)
cd simulator
..\backend\.venv\Scripts\python.exe app.py

# 3. Start the Flask + SocketIO backend (port 5000)
cd backend
.\.venv\Scripts\python.exe wsgi.py

# 4. Start the React Vite frontend (port 5173)
cd frontend
npm run dev
```

---

## 4. Test Verification

- **Backend (`backend\.venv\Scripts\python.exe -m pytest -v`):** 15 passed in 31.05s (`test_api_and_e2e.py`, `test_audit_repairs.py`, `test_correlation.py`, `test_investigation_and_rag.py`, `test_runbooks_and_contracts.py`).
- **Frontend (`npm test` & `npm run build`):** 1 passed in `App.test.jsx` (mocked `fetch`) and Vite production build succeeded.
