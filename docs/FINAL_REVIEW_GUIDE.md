# IT TRIAGE — Final Review & Feature Walkthrough Guide

**IT Triage** is an autonomous IT Incident Triage & Runbook Execution platform (`HYPERION 2026`) built with a React frontend, Flask + Socket.IO backend, real microservice fleet (`5001`, `5101`–`5105`), and SQLAlchemy database.

---

## 1. Command Center (Overview & Failure Simulator)
- **What it does:** Gives engineers a real-time snapshot of fleet availability (`7/7` services), active/resolved incidents, MTTR, and host CPU/RAM/Disk/API latency (`psutil`) without chart clutter.
- **How to demo:**
  1. Choose a failure scenario (e.g., *PostgreSQL Connection Pool Exhaustion*) or select a service/failure mode and click **Preview Dependency Impact** to see direct/indirect blast radius and SLA risk without modifying live state.
  2. Click **Run Scenario** (with *Auto-triage & contract* checked) to inject a fault, auto-correlate alerts into an incident, run Root Cause Analysis, and propose a remediation contract.
  3. Click **Recover System** or **Reset Simulation** to return all services to healthy state.

## 2. Incident Intelligence
- **What it does:** Collects and deduplicates alerts (`Alertmanager`, `HealthProber`, API, or User Reports), groups cascading alerts across dependent services into a single incident, and lets operators filter by severity (`P1`–`P4`), status, service, and time window.
- **How to demo:** Inspect an open incident, click **Investigate Root Cause**, **Propose Remediation**, or ingest a custom alert via **Ingest Alert**.

## 3. Root Cause Explorer
- **What it does:** Renders the interactive React Flow service dependency topology (`Edge API Gateway` -> `Payment API` / `Auth` / `Order` -> `Payment Core` -> `PostgreSQL Primary` / `Redis Cache`), highlighting root-cause nodes in red, downstream affected nodes in orange, and healthy services in green.
- **How to demo:** Select any incident to view **Confirmed Evidence** (real logs/metrics/deploys), **Probable Root Cause**, **Alternative Hypotheses**, and **Recommended Steps** (returns honest `inconclusive` if evidence is missing).

## 4. Runbook Center
- **What it does:** Stores `8` predefined SRE runbooks (`RB-001` through `RB-008`) with trigger conditions, preconditions, diagnostic/remediation steps, verification checks (`success_criteria`), timeout safety (`timeout_sec`), required permissions, and rollback strategies.
- **How to demo:** Select a target service and click **Execute** to run diagnostic + remediation steps and automatically probe the service's `/health` endpoint for verification (`Verification Done` vs `Verification Not Done / Failed`).

## 5. Remediation & Approvals
- **What it does:** Enforces a human-in-the-loop governance gate (`RemediationContract`) scored `0`–`100` by risk level and downstream blast radius. High/medium-risk actions stay pending until approved.
- **How to demo:** Click **Approve & Execute** (runs remediation + live recovery verification) or **Simulate Verification Failure** to see automatic rollback and escalation to Principal SRE.

## 6. Incident Memory (RAG & Analytics)
- **What it does:** Saves resolved and failed incident outcomes (`remediation_actions`, `approval_details`, lessons learned, MTTR/MTTD) into a searchable RAG knowledge base so future incidents match past fixes.
- **How to demo:** Search by keyword or incident ID to view matching past incidents, runbook success rates, and the immutable Audit Trail.

## 7. Monitoring & Registry
- **What it does:** Runs live connectivity checks against Prometheus, Alertmanager, Flask Webhook, Database, and WebSockets (reporting `DISCONNECTED` honestly when Docker containers aren't running), tracks real `psutil` host & Flask process metrics, and runs rolling Z-score **Statistical Anomaly Detection**.
- **How to demo:** Click **Probe All 7 Services** or **Test Alertmanager Webhook**.

## 8. Role-Based Automatic Notifications & AI Copilot
- **What it does:**
  - **Live Bell + Floating Popups + Notification Center:** Automatically routes role-specific alerts (`user` sees plain progress updates on their reported issues with zero technical logs; `developer` sees rich technical diagnostics for their assigned services; `admin` sees P1 infra, rollback/verification failures, multi-service outages, and security denials). Duplicate alerts are folded (`occurrence_count`) to prevent spam.
  - **AI Copilot Drawer:** Answers questions using real incident DB, RCA findings, and runbook data (`deterministic-grounded` mode when `LLM_API_KEY` is unset).
- **How to demo:** Click the operator badge in the header (`local-sre (SRE)`) to switch between `alice-customer (user)`, `dev-payments (developer)`, `dev-platform (developer)`, and `admin-lead (admin)`. Submit an issue as `alice-customer` and watch notifications trigger automatically across investigation, remediation, verification, and resolution.
