import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";

const mockOverview = {
  kpis: {
    total_services: 7,
    healthy_services: 6,
    unhealthy_services: 1,
    active_incidents: 1,
    critical_incidents: 1,
    resolved_incidents: 2,
    mttr_seconds: 32.0,
    alert_volume: 9,
    system_health_pct: 78.2,
    cpu_pct: 18.4,
    memory_pct: 52.1,
    memory_available_mb: 7200,
    memory_total_mb: 16384,
    disk_pct: 41.0,
    disk_available_gb: 120.5,
    api_response_time_ms: 4.2,
    error_rate_pct: 0.0,
  },
  host_metrics: {
    available: true,
    source: "psutil-host",
    cpu_pct: 18.4,
    memory_available_mb: 7200,
    memory_total_mb: 16384,
    net_bytes_sent_mb: 12.4,
    net_bytes_recv_mb: 44.1,
    timestamp: "2026-12-04T06:00:00Z",
  },
  application_metrics: {
    available: true,
    source: "flask-middleware+psutil-proc",
    pid: 1234,
    process_cpu_pct: 1.2,
    process_memory_mb: 48.5,
    total_requests: 12,
  },
  container_metrics: {
    available: false,
    source: "docker/cadvisor",
    reason: "Container runtime / cAdvisor not configured in local host mode",
    containers: [],
  },
  severity_distribution: [{ severity: "P1", count: 1 }],
  metric_series: [{ time: "11:00", cpu_pct: 18, memory_pct: 52, latency_ms: 4.2, error_rate: 0.0 }],
  incident_trend: [{ period: "12-04 11:00", opened: 1, resolved: 0 }],
  services: [
    {
      id: 1,
      slug: "order-service",
      name: "Order Processing Service",
      container_name: "sentinel-order-service",
      service_type: "http-microservice",
      port: 5104,
      health_endpoint: "http://127.0.0.1:5104/health",
      monitoring_status: "unreachable",
      status: "stopped",
      version: "v4.2.0",
      cpu_pct: null,
      memory_pct: null,
      response_time_ms: null,
      error_rate: null,
      dependencies: ["postgres-primary"],
      metric_source: "probe-unreachable",
      last_health_check: "2026-12-04T06:00:00Z",
    },
  ],
  recent_incidents: [
    {
      id: 3,
      code: "INC-2026-003",
      title: "Order Service Stopped",
      severity: "P1",
      status: "open",
      primary_service_name: "Order Processing Service",
      created_at: "2026-12-04T05:30:00Z",
    },
  ],
  live_events: [
    {
      id: 1,
      event_type: "alert_ingested",
      summary: "Order Processing Service Is STOPPED",
      timestamp: "2026-12-04T05:31:00Z",
    },
  ],
};

const mockRunbooks = [
  {
    id: 1,
    runbook_id: "RB-001",
    name: "Service Unavailable Recovery",
    description: "Restart and verify health",
    incident_types: ["service_unavailable"],
    preconditions: ["Probe failing"],
    diagnostic_steps: ["Check /health"],
    remediation_steps: ["Graceful restart"],
    verification_checks: ["HTTP 200 OK"],
    rollback_steps: ["Failover"],
    risk_level: "medium",
    estimated_duration_sec: 35,
    success_count: 1,
    failure_count: 0,
    success_rate: 100,
  },
];

const mockIntegrations = {
  integrations: {
    prometheus: { name: "Prometheus", connected: false, status: "disconnected", details: "Unreachable" },
    alertmanager: { name: "Alertmanager", connected: false, status: "disconnected", details: "Unreachable" },
    database: { name: "Database", connected: true, status: "connected", details: "SQLite responding" },
    flask_webhook: { name: "Flask Alertmanager Webhook", connected: true, status: "listening", details: "Endpoint active" },
    websocket: { name: "Flask-SocketIO Realtime Stream", connected: true, status: "listening", details: "Active" },
  },
  system_scopes: {
    host_machine: mockOverview.host_metrics,
    application_process: mockOverview.application_metrics,
    docker_containers: mockOverview.container_metrics,
  },
};

describe("IT Triage Frontend Dashboard", () => {
  beforeEach(() => {
    window.sessionStorage.setItem("it_triage_logged_in", "true");
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        const u = String(url);
        if (u.includes("/api/dashboard/overview")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockOverview) });
        }
        if (u.includes("/api/integrations/status")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockIntegrations) });
        }
        if (u.includes("/api/incidents/3")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                id: 3,
                code: "INC-2026-003",
                title: "Order Service Stopped",
                severity: "P1",
                status: "open",
                primary_service_name: "Order Processing Service",
                affected_services: ["order-service"],
                confirmed_evidence: [{ type: "log_entry", service: "order-service", detail: "Connection refused", timestamp: "2026-12-04T05:30:00Z" }],
                probable_cause: { title: "Service Unavailable", recommended_runbook_id: "RB-001", verification_status: "probable_unverified" },
                contributing_factors: [],
                alternative_hypotheses: [],
                alerts: [],
                timeline: [],
                logs: [],
                deployments: [],
              }),
          });
        }
        if (u.includes("/api/incidents")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ incidents: mockOverview.recent_incidents }) });
        }
        if (u.includes("/api/alerts")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ alerts: [] }) });
        }
        if (u.includes("/api/services/topology")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ nodes: [], edges: [] }) });
        }
        if (u.includes("/api/services")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ services: mockOverview.services }) });
        }
        if (u.includes("/api/runbooks")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ runbooks: mockRunbooks }) });
        }
        if (u.includes("/api/contracts")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ contracts: [] }) });
        }
        if (u.includes("/api/memory")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ memories: [] }) });
        }
        if (u.includes("/api/audit")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ events: [] }) });
        }
        if (u.includes("/api/telemetry/anomalies")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ anomaly_count: 0, anomalies: [], prometheus_live: false }),
          });
        }
        if (u.includes("/api/memory/analytics")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                mttd_seconds: 0.5,
                mttr_seconds: 32.0,
                total_incidents: 3,
                real_incident_count: 3,
                simulated_incident_count: 0,
                successful_remediation_rate_pct: 100,
                failed_remediation_rate_pct: 0,
                service_availability_pct: 85.7,
                most_affected_services: [{ service: "order-service", incident_count: 2 }],
                data_transparency_note: "Computed from 3 stored incident records",
              }),
          });
        }
        if (u.includes("/api/copilot/ask")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                answer: "Probable root cause for INC-2026-003 is Order Service Stopped.",
                mode: "deterministic-grounded",
                uncertainty: "low",
                references: ["INC-2026-003"],
              }),
          });
        }
        if (u.includes("/api/simulate/scenarios")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ scenarios: [], failure_modes: [] }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
      })
    );
  });

  it("renders IT Triage KPIs, N/A for stopped service, and switches pages", async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getAllByText("IT Triage").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("32s")).toBeInTheDocument();
      expect(screen.getByText("STOPPED")).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByRole("button", { name: /Runbook Center/i })[0]);
    await waitFor(() => {
      expect(screen.getAllByText("Service Unavailable Recovery").length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getAllByRole("button", { name: /Monitoring & Registry/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Verified Service Registry/i)).toBeInTheDocument();
      expect(screen.getAllByText("DISCONNECTED").length).toBe(2);
    });

    fireEvent.click(screen.getByRole("button", { name: /AI Copilot/i }));
    await waitFor(() => {
      expect(screen.getByText("AI Incident Copilot")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Why did this incident occur\?/i }));
    await waitFor(() => {
      expect(screen.getByText(/Probable root cause for INC-2026-003/i)).toBeInTheDocument();
    });
  });

  it("opens Operator Session & RBAC modal and signs in cleanly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        const u = String(url);
        if (u.includes("/api/auth/login")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                token: "signed-test-token",
                username: "sre-lead",
                role: "admin",
              }),
          });
        }
        if (u.includes("/api/auth/me")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                username: "sre-operator",
                role: "sre",
                authenticated: false,
                require_auth: false,
              }),
          });
        }
        if (u.includes("/api/dashboard/overview")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockOverview) });
        }
        if (u.includes("/api/services")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ services: mockOverview.services }) });
        }
        if (u.includes("/api/incidents")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ incidents: mockOverview.recent_incidents }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ alerts: [], runbooks: mockRunbooks, contracts: [], memories: [], events: [], scenarios: [], failure_modes: [] }) });
      })
    );

    render(<App />);
    const sessionBtn = await screen.findByTitle("Operator Session & RBAC Role");
    fireEvent.click(sessionBtn);

    await waitFor(() => {
      expect(screen.getByText("Operator Session & RBAC")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Issue Session Token/i }));
    await waitFor(() => {
      expect(window.sessionStorage.getItem("it_triage_token")).toBe("signed-test-token");
    });
  });

  it("renders Notification Bell badge and role-based Notification Center", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        const u = String(url);
        if (u.includes("/api/auth/me")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                username: "alice-customer",
                role: "user",
                authenticated: "true",
                require_auth: false,
              }),
          });
        }
        if (u.includes("/api/notifications/preferences")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                smtp_configured: false,
                preferences: {
                  in_app_enabled: true,
                  browser_push_enabled: true,
                  email_enabled: false,
                  min_severity: "P4",
                  notify_on_investigation: true,
                  notify_on_remediation: true,
                  notify_on_resolution: true,
                },
              }),
          });
        }
        if (u.includes("/api/notifications/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ history: [] }),
          });
        }
        if (u.includes("/api/notifications")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                username: "alice-customer",
                role: "user",
                unread_count: 1,
                assigned_services: [],
                notifications: [
                  {
                    id: 10,
                    recipient_username: "alice-customer",
                    recipient_role: "user",
                    incident_id: 3,
                    incident_code: "INC-2026-003",
                    incident_status: "investigating",
                    event_type: "investigation_started",
                    priority: "critical",
                    severity: "P1",
                    title: "Investigation Started (INC-2026-003)",
                    message: "Our technical team is currently investigating your reported issue. Incident ID: INC-2026-003.",
                    technical_details: {},
                    occurrence_count: 1,
                    is_read: false,
                    created_at: "2026-12-04T06:00:00Z",
                    updated_at: "2026-12-04T06:00:00Z",
                  },
                ],
              }),
          });
        }
        if (u.includes("/api/dashboard/overview")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockOverview) });
        }
        if (u.includes("/api/services")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ services: mockOverview.services }) });
        }
        if (u.includes("/api/incidents")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ incidents: mockOverview.recent_incidents }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ alerts: [], runbooks: mockRunbooks, contracts: [], memories: [], events: [], scenarios: [], failure_modes: [], accounts: [] }) });
      })
    );

    render(<App />);
    const badge = await screen.findByTestId("unread-notification-badge");
    expect(badge).toHaveTextContent("1");
    expect(screen.getByTestId("live-notification-popups")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: /Notification Center/i })[0]);
    await waitFor(() => {
      expect(screen.getByText(/Customer Issue Updates/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Investigation Started \(INC-2026-003\)/i).length).toBeGreaterThanOrEqual(1);
    });
  });

  it("shows role-based LoginPage first when logged out and enters dashboard on sign-in", async () => {
    window.sessionStorage.clear();
    vi.stubGlobal(
      "fetch",
      vi.fn((url) => {
        const u = String(url);
        if (u.includes("/api/auth/login")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                token: "dev-login-token",
                username: "dev-payments",
                role: "developer",
              }),
          });
        }
        if (u.includes("/api/auth/me")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                username: "dev-payments",
                role: "developer",
                authenticated: "true",
                require_auth: false,
              }),
          });
        }
        if (u.includes("/api/dashboard/overview")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve(mockOverview) });
        }
        if (u.includes("/api/services")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ services: mockOverview.services }) });
        }
        if (u.includes("/api/incidents")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({ incidents: mockOverview.recent_incidents }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ alerts: [], runbooks: mockRunbooks, contracts: [], memories: [], events: [], scenarios: [], failure_modes: [], notifications: [], unread_count: 0, accounts: [] }) });
      })
    );

    render(<App />);
    expect(screen.getByText("1. Select Your Role")).toBeInTheDocument();
    expect(screen.getByText("User / Customer")).toBeInTheDocument();
    expect(screen.getByText("Software Developer")).toBeInTheDocument();
    expect(screen.getByText("SRE / DevOps Engineer")).toBeInTheDocument();
    expect(screen.getByText("Admin / Engineering Lead")).toBeInTheDocument();
    expect(screen.getByText("Viewer / Stakeholder")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Software Developer"));
    fireEvent.click(screen.getByRole("button", { name: /Sign In as dev-payments \(DEVELOPER\)/i }));

    await waitFor(() => {
      expect(screen.getByText("Autonomous Triage Flow:")).toBeInTheDocument();
      expect(window.sessionStorage.getItem("it_triage_token")).toBe("dev-login-token");
    });
  });
});
