# IT Triage
### Autonomous IT Incident Triage & Runbook Execution Agent
> *HYPERION 2026 | Problem Statement 2.1*

IT Triage is an enterprise AIOps & self-healing SRE platform demonstrating the complete operational lifecycle:

`DETECT → CORRELATE → INVESTIGATE → PREDICT/ANOMALY → RECOMMEND → APPROVE → REMEDIATE → VERIFY → LEARN`

---

## Core Capabilities

1. **Real Telemetry, Probing & Statistical Anomaly Detection (`backend/app/services/`):**
   - **Host Scope (`psutil`):** Live CPU %, memory %, available/total RAM, disk %/free GB, and network TX/RX counters (`system_metrics.py`).
   - **Application Scope:** Real Flask HTTP request latency & 5xx error tracking + backend process `psutil.Process` stats.
   - **Container Scope:** Queries cAdvisor (`CADVISOR_URL`) when running in Docker; reports `N/A` when unavailable locally.
   - **7 Monitored Services:** Actively probes `api-gateway` (`5101`), `payment-api` (`5102`), `auth-service` (`5103`), `payment-service` (`5001`), `order-service` (`5104`), `redis-cache` (`5105`), and `postgres-primary` (`SELECT 1` DB probe).
   - **Statistical Anomaly Detection (`anomaly_detector.py`):** Rolling mean, moving standard deviation, z-score (`>= 2.0`), and rate-of-change detection separated explicitly from static threshold breaches (`GET /api/telemetry/anomalies`).
2. **Prometheus, Alertmanager & Correlation (`correlation.py`, `integrations.py`):**
   - Prometheus scrape targets for all 7 services + `cadvisor` + `node-exporter`, and 7 alert rules (`monitoring/prometheus/alert_rules.yml`).
   - Alertmanager v4 webhook (`POST /api/alerts/webhook`) handling `firing` and `resolved` notifications, fingerprint deduplication, alert acknowledgement, and dependency-aware incident grouping.
   - Live verified integration status (`GET /api/integrations/status`).
3. **Intelligent Root Cause Analysis 2.0 & AI Incident Copilot (`investigation_engine.py`, `copilot.py`):**
   - Multi-signal candidate ranking across CPU, memory, latency, error rate, service health, dependency graph, temporal precedence, logs, deployments, and historical memory.
   - Strictly separates confirmed evidence, probable cause, contributing factors, alternative hypotheses, and unknown/unavailable evidence (returning `inconclusive` when telemetry is insufficient).
   - Context-aware **AI Incident Copilot** (`POST /api/copilot/ask`) with optional LLM (`LLM_API_KEY`) and deterministic grounded fallback.
4. **Isolated Failure Impact Simulator (`simulator.py`):**
   - Read-only dependency propagation preview (`POST /api/simulate/impact-preview`), labeled simulated faults (`is_simulated=True`), and isolated simulation reset (`POST /api/simulate/reset`).
5. **Runbooks, Governed Remediation & Memory Analytics (`runbook_engine.py`, `rag_memory.py`, `analytics.py`):**
   - 8 predefined SRE runbooks (`RB-001`–`RB-008`), quantitative risk contracts, RBAC-protected human approval gates (`security.py`), post-execution verification with rollback/escalation, RAG similarity search, and real MTTD/MTTR/availability analytics (`GET /api/memory/analytics`).

---

## Running Locally

```powershell
# 1. Start the 5-service microservice fleet (ports 5101-5105)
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

Open **http://localhost:5173/** in your browser.

---

## Running with Docker Compose

```bash
cp .env.example .env
docker compose up --build
```
- **Dashboard UI:** http://localhost:3000
- **Backend API:** http://localhost:5000
- **Prometheus:** http://localhost:9090
- **Alertmanager:** http://localhost:9093
- **Grafana:** http://localhost:3001 (`admin` / `admin`)

---

## Automated Tests

```powershell
# Backend (20 Pytest cases)
cd backend
.\.venv\Scripts\python.exe -m pytest -v

# Frontend (Vitest + Vite build)
cd frontend
npm test
npm run build
```
