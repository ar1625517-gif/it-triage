import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  History,
  Radio,
  RefreshCw,
  Shield,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { api, createSocketConnection } from "./api/client";
import CommandCenter from "./pages/CommandCenter";
import IncidentIntelligence from "./pages/IncidentIntelligence";
import RootCauseExplorer from "./pages/RootCauseExplorer";
import RunbookCenter from "./pages/RunbookCenter";
import RemediationApprovals from "./pages/RemediationApprovals";
import IncidentMemory from "./pages/IncidentMemory";
import MonitoringIntegrations from "./pages/MonitoringIntegrations";

const NAV_GROUPS = [
  {
    section: "Operations",
    items: [
      {
        id: "command",
        label: "Command Center",
        icon: Activity,
        subtitle: "Operational overview, service availability & real-time host telemetry",
      },
      {
        id: "incidents",
        label: "Incident Intelligence",
        icon: AlertTriangle,
        subtitle: "Alert deduplication, correlation & incident lifecycle triage",
      },
      {
        id: "rca",
        label: "Root Cause Explorer",
        icon: BrainCircuit,
        subtitle: "Service dependency topology & multi-signal root-cause analysis",
      },
    ],
  },
  {
    section: "Automation & Governance",
    items: [
      {
        id: "runbooks",
        label: "Runbook Center",
        icon: BookOpen,
        subtitle: "Predefined SRE diagnostic, remediation & verification runbooks",
      },
      {
        id: "approvals",
        label: "Remediation & Approvals",
        icon: FileCheck2,
        subtitle: "Risk-evaluated contracts, human authorization & verification logs",
      },
    ],
  },
  {
    section: "Knowledge & Infrastructure",
    items: [
      {
        id: "memory",
        label: "Incident Memory",
        icon: History,
        subtitle: "Searchable historical incident knowledge base & audit trail",
      },
      {
        id: "integrations",
        label: "Monitoring & Registry",
        icon: Radio,
        subtitle: "Service registry, Prometheus & Alertmanager connectivity",
      },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export default function App() {
  const [activePage, setActivePage] = useState("command");
  const [overview, setOverview] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [services, setServices] = useState([]);
  const [runbooks, setRunbooks] = useState([]);
  const [contracts, setContracts] = useState([]);
  const [memories, setMemories] = useState([]);
  const [auditEvents, setAuditEvents] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [integrationsData, setIntegrationsData] = useState(null);

  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const [selectedIncidentDetail, setSelectedIncidentDetail] = useState(null);
  const [topology, setTopology] = useState({ nodes: [], edges: [] });

  const [wsConnected, setWsConnected] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = "info") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const refreshAll = useCallback(async () => {
    try {
      const [
        ov,
        incRes,
        alRes,
        svcRes,
        rbRes,
        ctrRes,
        memRes,
        audRes,
        scRes,
        intRes,
      ] = await Promise.all([
        api.getOverview(),
        api.getIncidents(),
        api.getAlerts(),
        api.getServices(),
        api.getRunbooks(),
        api.getContracts(),
        api.getMemories(),
        api.getAuditEvents(),
        api.getScenarios(),
        api.getIntegrationsStatus(),
      ]);
      setLoadError(null);
      setOverview(ov);
      setIncidents(incRes.incidents || []);
      setAlerts(alRes.alerts || []);
      setServices(svcRes.services || []);
      setRunbooks(rbRes.runbooks || []);
      setContracts(ctrRes.contracts || []);
      setMemories(memRes.memories || []);
      setAuditEvents(audRes.events || []);
      setScenarios(scRes.scenarios || []);
      setIntegrationsData(intRes);

      setSelectedIncidentId((prev) => {
        if (prev) return prev;
        const firstActive = (incRes.incidents || []).find((i) => i.status !== "resolved");
        return firstActive?.id || incRes.incidents?.[0]?.id || null;
      });
    } catch (err) {
      setLoadError(err.message);
      showToast(err.message, "error");
    }
  }, []);

  const refreshSelectedIncident = useCallback(async (incId) => {
    if (!incId) return;
    try {
      const [detail, topo] = await Promise.all([
        api.getIncidentDetail(incId),
        api.getTopology(incId),
      ]);
      setSelectedIncidentDetail(detail);
      setTopology(topo);
    } catch {
      // Ignore transient errors if DB reset
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (selectedIncidentId) {
      refreshSelectedIncident(selectedIncidentId);
    } else {
      api.getTopology().then(setTopology).catch(() => {});
    }
  }, [selectedIncidentId, refreshSelectedIncident]);

  useEffect(() => {
    let socket;
    try {
      socket = createSocketConnection();
      socket.on("connect", () => setWsConnected(true));
      socket.on("disconnect", () => setWsConnected(false));
      const handleEvent = () => {
        refreshAll();
        if (selectedIncidentId) refreshSelectedIncident(selectedIncidentId);
      };
      socket.on("telemetry_tick", () => {
        api.getOverview().then(setOverview).catch(() => {});
        api.getServices().then((r) => setServices(r.services || [])).catch(() => {});
      });
      socket.on("alert_created", handleEvent);
      socket.on("alert_updated", handleEvent);
      socket.on("incident_updated", handleEvent);
      socket.on("contract_updated", handleEvent);
    } catch {
      setWsConnected(false);
    }
    const pollId = setInterval(refreshAll, 15000);
    return () => {
      clearInterval(pollId);
      if (socket) socket.disconnect();
    };
  }, [refreshAll, refreshSelectedIncident, selectedIncidentId]);

  const runAction = async (fn, successMsg) => {
    setBusyAction(true);
    try {
      const result = await fn();
      await refreshAll();
      if (selectedIncidentId) await refreshSelectedIncident(selectedIncidentId);
      if (successMsg) showToast(successMsg, "success");
      return result;
    } catch (err) {
      showToast(err.message, "error");
      throw err;
    } finally {
      setBusyAction(false);
    }
  };

  const pendingApprovalsCount = contracts.filter(
    (c) => c.approval_status === "pending"
  ).length;
  const activeIncidentsCount = overview?.kpis?.active_incidents ?? 0;
  const healthyServices = overview?.kpis?.healthy_services ?? 0;
  const totalServices = overview?.kpis?.total_services ?? 0;
  const currentNav = ALL_NAV_ITEMS.find((i) => i.id === activePage) || ALL_NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-[#172B4D] flex flex-col lg:flex-row">
      {/* Enterprise White Sidebar Navigation */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E2E8F0] bg-white">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[#E2E8F0]">
          <div className="w-9 h-9 rounded-xl bg-[#142B4A] flex items-center justify-center shadow-sm">
            <Shield className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-[#142B4A]">IT Triage</h1>
              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
                2026
              </span>
            </div>
            <p className="text-[11px] text-[#64748B] truncate font-medium">HYPERION 2026</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.section}>
              <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-widest text-[#64748B]">
                {group.section}
              </div>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActivePage(item.id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-xs font-medium transition-all ${
                        active
                          ? "bg-[#EFF6FF] text-[#142B4A] font-semibold border border-[#BFDBFE]"
                          : "text-[#64748B] hover:text-[#142B4A] hover:bg-[#F8FAFC] border border-transparent"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? "text-[#2563EB]" : "text-[#64748B]"
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === "approvals" && pendingApprovalsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] tabular-nums">
                          {pendingApprovalsCount}
                        </span>
                      )}
                      {item.id === "incidents" && activeIncidentsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] tabular-nums">
                          {activeIncidentsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Fleet & Connectivity Footer */}
        <div className="p-3 border-t border-[#E2E8F0] bg-[#FAFCFF]">
          <div className="p-3 rounded-xl bg-white border border-[#E2E8F0] space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#64748B] font-medium">Service Availability</span>
              <span className="font-mono font-semibold text-[#142B4A] tabular-nums">
                {healthyServices}/{totalServices} Healthy
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  healthyServices === totalServices ? "bg-[#16A34A]" : "bg-[#D97706]"
                }`}
                style={{
                  width: `${totalServices ? (healthyServices / totalServices) * 100 : 0}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between pt-1 text-[10px]">
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  wsConnected ? "text-[#16A34A]" : "text-[#64748B]"
                }`}
              >
                {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {wsConnected ? "Live WebSocket" : "Sync Polling"}
              </span>
              <span className="font-mono text-[#64748B]">PS 2.1</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Context Header */}
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
          <div className="max-w-[1560px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden w-8 h-8 rounded-lg bg-[#142B4A] flex items-center justify-center">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="lg:hidden font-bold text-[#142B4A]">IT Triage</span>
                  <span className="hidden lg:inline font-medium text-[#64748B]">IT Triage</span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span className="font-semibold text-[#142B4A] truncate">
                    {currentNav.label}
                  </span>
                </div>
                <p className="text-[11px] text-[#64748B] truncate hidden sm:block">
                  {currentNav.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {pendingApprovalsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActivePage("approvals")}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] hover:bg-[#FEF3C7] transition-colors"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  {pendingApprovalsCount} Approval Pending
                </button>
              )}

              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  runAction(() => api.probeServices(), "Probed all 7 monitored services")
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#142B4A] border border-[#E2E8F0] shadow-xs disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] ${busyAction ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Probe Fleet</span>
              </button>

              <span
                className={`lg:hidden inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border font-medium ${
                  wsConnected
                    ? "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]"
                    : "bg-[#F1F5F9] text-[#64748B] border-[#CBD5E1]"
                }`}
              >
                {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {wsConnected ? "Live" : "Sync"}
              </span>
            </div>
          </div>

          {/* Mobile/Tablet Horizontal Navigation */}
          <nav className="lg:hidden px-4 flex items-center gap-1.5 overflow-x-auto pb-2.5 border-t border-[#E2E8F0] pt-2 bg-white">
            {ALL_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActivePage(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#EFF6FF] text-[#142B4A] font-semibold border border-[#BFDBFE]"
                      : "text-[#64748B] hover:text-[#142B4A] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? "text-[#2563EB]" : "text-[#64748B]"}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Error State Banner if Backend Offline */}
        {loadError && !overview && (
          <div className="max-w-[1560px] w-full mx-auto px-4 sm:px-6 pt-4">
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs flex items-center justify-between">
              <span>Unable to reach IT Triage backend API: {loadError}</span>
              <button
                type="button"
                onClick={refreshAll}
                className="px-3 py-1 rounded-md bg-white border border-[#FECACA] font-semibold hover:bg-[#FEF2F2]"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm">
            <div
              className={`px-4 py-3 rounded-xl text-xs font-medium border shadow-lg flex items-center gap-2.5 bg-white ${
                toast.type === "error"
                  ? "border-[#FECACA] text-[#DC2626]"
                  : "border-[#BFDBFE] text-[#142B4A]"
              }`}
            >
              {toast.type === "error" ? (
                <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
              )}
              <span className="flex-1">{toast.msg}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-[#64748B] hover:text-[#142B4A]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Page Content */}
        <main className="flex-1 max-w-[1560px] w-full mx-auto px-4 sm:px-6 py-6">
          {activePage === "command" && (
            <CommandCenter
              overview={overview}
              scenarios={scenarios}
              busyAction={busyAction}
              onTriggerScenario={async (scenario, autoPipeline) => {
                const res = await runAction(
                  () => api.triggerScenario(scenario, autoPipeline),
                  `Triggered scenario '${scenario}'`
                );
                if (res?.incident_id) setSelectedIncidentId(res.incident_id);
              }}
              onRecoverAll={() =>
                runAction(() => api.recoverAll(), "All services restored to healthy baseline")
              }
              onProbeServices={() =>
                runAction(() => api.probeServices(), "Probed all 7 monitored services")
              }
              onOpenIncident={(id) => {
                setSelectedIncidentId(id);
                setActivePage("incidents");
              }}
            />
          )}

          {activePage === "incidents" && (
            <IncidentIntelligence
              incidents={incidents}
              alerts={alerts}
              services={services}
              selectedIncidentId={selectedIncidentId}
              selectedIncidentDetail={selectedIncidentDetail}
              busyAction={busyAction}
              onSelectIncident={setSelectedIncidentId}
              onInvestigate={(id) =>
                runAction(() => api.investigateIncident(id), "Root-cause investigation completed")
              }
              onEscalate={(id) =>
                runAction(() => api.escalateIncident(id), "Incident escalated to Principal SRE")
              }
              onIngestAlert={async (payload) => {
                const res = await runAction(
                  () => api.ingestAlert(payload),
                  "Alert processed by correlation engine"
                );
                if (res?.incident_id) setSelectedIncidentId(res.incident_id);
              }}
              onAcknowledgeAlert={(alertId) =>
                runAction(() => api.acknowledgeAlert(alertId), "Alert acknowledged")
              }
              onNavigateToRca={(id) => {
                setSelectedIncidentId(id);
                setActivePage("rca");
              }}
            />
          )}

          {activePage === "rca" && (
            <RootCauseExplorer
              incidents={incidents}
              selectedIncidentId={selectedIncidentId}
              incidentDetail={selectedIncidentDetail}
              topology={topology}
              busyAction={busyAction}
              onSelectIncident={setSelectedIncidentId}
              onInvestigate={(id) =>
                runAction(() => api.investigateIncident(id), "Root-cause investigation updated")
              }
              onProposeContract={async (id, runbookId) => {
                await runAction(
                  () => api.proposeRemediation(id, { runbook_id: runbookId }),
                  `Remediation Contract created for ${runbookId}`
                );
                setActivePage("approvals");
              }}
            />
          )}

          {activePage === "runbooks" && (
            <RunbookCenter
              runbooks={runbooks}
              services={services}
              busyAction={busyAction}
              onExecuteRunbook={(code, slug) =>
                runAction(
                  () => api.executeRunbookDirect(code, slug),
                  `Executed ${code} on ${slug}`
                )
              }
            />
          )}

          {activePage === "approvals" && (
            <RemediationApprovals
              contracts={contracts}
              busyAction={busyAction}
              onApproveContract={(id, payload) =>
                runAction(
                  () => api.approveContract(id, payload),
                  "Contract approved, executed, and verified!"
                )
              }
              onRejectContract={(id, payload) =>
                runAction(
                  () => api.rejectContract(id, payload),
                  "Contract rejected and incident escalated"
                )
              }
            />
          )}

          {activePage === "memory" && (
            <IncidentMemory
              memories={memories}
              runbooks={runbooks}
              auditEvents={auditEvents}
              onSearchMemory={(q) => api.searchMemories(q)}
            />
          )}

          {activePage === "integrations" && (
            <MonitoringIntegrations
              integrationsData={integrationsData}
              services={services}
              busyAction={busyAction}
              onRefreshIntegrations={() =>
                runAction(
                  () => api.getIntegrationsStatus(),
                  "Integration connectivity re-verified"
                )
              }
              onProbeServices={() =>
                runAction(() => api.probeServices(), "Probed all 7 monitored services")
              }
              onTestWebhook={() =>
                runAction(
                  () => api.testWebhookIntegration(),
                  "Alertmanager test webhook processed by backend"
                )
              }
            />
          )}
        </main>
      </div>
    </div>
  );
}
