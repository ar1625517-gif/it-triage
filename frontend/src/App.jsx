import React, { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  BrainCircuit,
  FileCheck2,
  History,
  Radio,
  Shield,
  Wifi,
  WifiOff,
} from "lucide-react";
import { api, createSocketConnection } from "./api/client";
import CommandCenter from "./pages/CommandCenter";
import IncidentIntelligence from "./pages/IncidentIntelligence";
import RootCauseExplorer from "./pages/RootCauseExplorer";
import RunbookCenter from "./pages/RunbookCenter";
import RemediationApprovals from "./pages/RemediationApprovals";
import IncidentMemory from "./pages/IncidentMemory";
import MonitoringIntegrations from "./pages/MonitoringIntegrations";

const NAV_ITEMS = [
  { id: "command", label: "Command Center", icon: Activity },
  { id: "incidents", label: "Incident Intelligence", icon: AlertTriangle },
  { id: "rca", label: "Root Cause Explorer", icon: BrainCircuit },
  { id: "runbooks", label: "Runbook Center", icon: BookOpen },
  { id: "approvals", label: "Remediation & Approvals", icon: FileCheck2 },
  { id: "memory", label: "Incident Memory", icon: History },
  { id: "integrations", label: "Monitoring & Registry", icon: Radio },
];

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

  return (
    <div className="min-h-screen bg-[#070910] text-slate-100 flex flex-col">
      {/* Top Command Header */}
      <header className="sticky top-0 z-30 border-b border-[#1A2237] bg-[#070910]/90 backdrop-blur-md">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center shadow-lg shadow-violet-600/25">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-wide text-white">
                  IT Triage
                </h1>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/30">
                  HYPERION 2026
                </span>
              </div>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Autonomous IT Incident Triage &amp; Runbook Execution Agent
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border ${
                wsConnected
                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                  : "bg-slate-800/70 text-slate-400 border-slate-700"
              }`}
            >
              {wsConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {wsConnected ? "Live WebSocket" : "Sync Polling"}
            </span>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto pb-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-gradient-to-r from-violet-600/25 to-blue-600/25 text-white border border-violet-500/40"
                    : "text-slate-400 hover:text-slate-200 hover:bg-[#0E1320]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
                {item.id === "approvals" && pendingApprovalsCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500/25 text-amber-300">
                    {pendingApprovalsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50">
          <div
            className={`px-4 py-2.5 rounded-xl text-xs font-medium border shadow-xl ${
              toast.type === "error"
                ? "bg-rose-950/95 border-rose-500/50 text-rose-200"
                : "bg-[#0E1525]/95 border-violet-500/50 text-slate-100"
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {/* Active Page Content */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-6">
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
  );
}
