import { io } from "socket.io-client";

const API_BASE = import.meta.env.VITE_API_URL || "";
const WS_URL = import.meta.env.VITE_WS_URL || undefined;

async function request(path, options = {}) {
  const token =
    typeof window !== "undefined" ? window.sessionStorage?.getItem("it_triage_token") : null;
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getOverview: () => request("/api/dashboard/overview"),
  getTelemetryAnomalies: () => request("/api/telemetry/anomalies"),
  getServices: () => request("/api/services"),
  probeServices: () => request("/api/services/probe", { method: "POST" }),
  getTopology: (incidentId) =>
    request(`/api/services/topology${incidentId ? `?incident_id=${incidentId}` : ""}`),
  getIntegrationsStatus: () => request("/api/integrations/status"),
  testWebhookIntegration: () =>
    request("/api/integrations/test-webhook", { method: "POST" }),
  getAlerts: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/alerts${qs ? `?${qs}` : ""}`);
  },
  ingestAlert: (payload) =>
    request("/api/alerts", { method: "POST", body: JSON.stringify(payload) }),
  acknowledgeAlert: (id, actor = "sre-oncall") =>
    request(`/api/alerts/${id}/acknowledge`, {
      method: "POST",
      body: JSON.stringify({ actor }),
    }),
  getIncidents: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/incidents${qs ? `?${qs}` : ""}`);
  },
  getIncidentDetail: (id) => request(`/api/incidents/${id}`),
  investigateIncident: (id) =>
    request(`/api/incidents/${id}/investigate`, { method: "POST" }),
  proposeRemediation: (id, payload = {}) =>
    request(`/api/incidents/${id}/remediate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  escalateIncident: (id, payload = {}) =>
    request(`/api/incidents/${id}/escalate`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getRunbooks: () => request("/api/runbooks"),
  executeRunbookDirect: (runbookCode, serviceSlug) =>
    request(`/api/runbooks/${runbookCode}/execute`, {
      method: "POST",
      body: JSON.stringify({ service_slug: serviceSlug }),
    }),
  getContracts: () => request("/api/contracts"),
  approveContract: (id, payload = {}) =>
    request(`/api/contracts/${id}/approve`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  rejectContract: (id, payload = {}) =>
    request(`/api/contracts/${id}/reject`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  executeContract: (id, payload = {}) =>
    request(`/api/contracts/${id}/execute`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getMemories: () => request("/api/memory"),
  searchMemories: (q) =>
    request(`/api/memory/search?q=${encodeURIComponent(q)}`),
  getMemoryAnalytics: () => request("/api/memory/analytics"),
  getAuditEvents: () => request("/api/audit"),
  getScenarios: () => request("/api/simulate/scenarios"),
  previewFailureImpact: (serviceSlug, failureMode) =>
    request("/api/simulate/impact-preview", {
      method: "POST",
      body: JSON.stringify({ service_slug: serviceSlug, failure_mode: failureMode }),
    }),
  triggerCustomSimulation: (serviceSlug, failureMode, autoPipeline = false) =>
    request("/api/simulate/custom", {
      method: "POST",
      body: JSON.stringify({
        service_slug: serviceSlug,
        failure_mode: failureMode,
        auto_pipeline: autoPipeline,
      }),
    }),
  triggerScenario: (scenario, autoPipeline = false) =>
    request("/api/simulate/scenario", {
      method: "POST",
      body: JSON.stringify({ scenario, auto_pipeline: autoPipeline }),
    }),
  resetSimulation: () =>
    request("/api/simulate/reset", { method: "POST" }),
  recoverAll: () =>
    request("/api/simulate/recover-all", { method: "POST" }),
  askCopilot: (question, incidentId = null) =>
    request("/api/copilot/ask", {
      method: "POST",
      body: JSON.stringify({ question, incident_id: incidentId }),
    }),
  getAuthMe: () => request("/api/auth/me"),
  getAuthAccounts: () => request("/api/auth/accounts"),
  loginOperator: (payload) =>
    request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reportUserIssue: (payload) =>
    request("/api/incidents/report", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getNotifications: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/notifications${qs ? `?${qs}` : ""}`);
  },
  getUnreadNotificationCount: () => request("/api/notifications/unread-count"),
  getNotificationHistory: (params = {}) => {
    const qs = new URLSearchParams(params).toString();
    return request(`/api/notifications/history${qs ? `?${qs}` : ""}`);
  },
  markNotificationRead: (id) =>
    request(`/api/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () =>
    request("/api/notifications/read-all", { method: "POST" }),
  getNotificationPreferences: () => request("/api/notifications/preferences"),
  updateNotificationPreferences: (payload) =>
    request("/api/notifications/preferences", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  getNotificationAssignments: () => request("/api/notifications/assignments"),
};

export function createSocketConnection() {
  return io(WS_URL, {
    transports: ["websocket", "polling"],
    reconnectionAttempts: 5,
  });
}
