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
      { id: "command", label: "Command Center", icon: Activity, subtitle: "Real-time SRE fleet & host telemetry" },
      { id: "incidents", label: "Incident Intelligence", icon: AlertTriangle, subtitle: "Alert correlation, deduplication & triage" },
      { id: "rca", label: "Root Cause Explorer", icon: BrainCircuit, subtitle: "Dependency graph & multi-signal RCA" },
    ],
  },
  {
    section: "Automation & Governance",
    items: [
      { id: "runbooks", label: "Runbook Center", icon: BookOpen, subtitle: "Predefined SRE diagnostic & repair playbooks" },
      { id: "approvals", label: "Remediation & Approvals", icon: FileCheck2, subtitle: "Risk-scored contracts & human authorization" },
    ],
  },
  {
    section: "Intelligence & Infra",
    items: [
      { id: "memory", label: "Incident Memory", icon: History, subtitle: "Semantic RAG knowledge base & audit trail" },
      { id: "integrations", label: "Monitoring & Registry", icon: Radio, subtitle: "Live probes, Prometheus & Alertmanager status" },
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
    <div className="min-h-screen bg-[#06080F] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar Navigation */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-800/80 bg-[#080C16]">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/80">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 flex items-center justify-center shadow-lg shadow-violet-600/25 ring-1 ring-white/15">
            <Shield className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-white">IT Triage</h1>
              <span className="text-[9px] font-mono font-semibold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                SRE
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate">HYPERION 2026 · PS 2.1</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
          {NAV_GROUPS.map((group) => (
            <div key={group.section}>
              <div className="px-3 mb-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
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
                          ? "bg-gradient-to-r from-violet-600/20 to-blue-600/15 text-white border border-violet-500/35 shadow-sm"
                          : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/45 border border-transparent"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 truncate">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? "text-violet-300" : "text-slate-400"
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.id === "approvals" && pendingApprovalsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 tabular-nums">
                          {pendingApprovalsCount}
                        </span>
                      )}
                      {item.id === "incidents" && activeIncidentsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30 tabular-nums">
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

        {/* Sidebar Live Health Summary Footer */}
        <div className="p-3 border-t border-slate-800/80 space-y-2.5">
          <div className="p-3 rounded-xl bg-[#0B1120] border border-slate-800/90 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400 font-medium">Cluster Fleet</span>
              <span className="font-mono font-semibold text-slate-200 tabular-nums">
                {healthyServices}/{totalServices} Healthy
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  healthyServices === totalServices ? "bg-emerald-500" : "bg-amber-500"
                }`}
                style={{
                  width: `${totalServices ? (healthyServices / totalServices) * 100 : 0}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between pt-1 text-[10px]">
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  wsConnected ? "text-emerald-400" : "text-slate-400"
                }`}
              >
                {wsConnected ? (
                  <Wifi className="w-3 h-3" />
                ) : (
                  <WifiOff className="w-3 h-3" />
                )}
                {wsConnected ? "Live WebSocket" : "Sync Polling"}
              </span>
              <span className="font-mono text-slate-500">v2.1</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Context Header */}
        <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#06080F]/90 backdrop-blur-md">
          <div className="max-w-[1560px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden w-8 h-8 rounded-lg bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="lg:hidden font-bold text-white">IT Triage</span>
                  <span className="hidden lg:inline font-medium text-slate-400">IT Triage</span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
                  <span className="font-semibold text-slate-100 truncate">
                    {currentNav.label}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                  {currentNav.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {pendingApprovalsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActivePage("approvals")}
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-amber-500/12 text-amber-300 border border-amber-500/30 hover:bg-amber-500/20 transition-colors"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Probe Fleet</span>
              </button>

              <span
                className={`lg:hidden inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border ${
                  wsConnected
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                    : "bg-slate-800/70 text-slate-400 border-slate-700"
                }`}
              >
                {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
                {wsConnected ? "Live" : "Sync"}
              </span>
            </div>
          </div>

          {/* Mobile/Tablet Navigation Strip */}
          <nav className="lg:hidden px-4 flex items-center gap-1 overflow-x-auto pb-2.5 border-t border-slate-800/50 pt-2">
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
                      ? "bg-violet-600/25 text-white border border-violet-500/40"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm">
            <div
              className={`px-4 py-3 rounded-xl text-xs font-medium border shadow-2xl flex items-center gap-2.5 ${
                toast.type === "error"
                  ? "bg-rose-950/95 border-rose-500/50 text-rose-100"
                  : "bg-[#0D1424]/95 border-violet-500/45 text-slate-100"
              }`}
            >
              {toast.type === "error" ? (
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className="flex-1">{toast.msg}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-white"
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
