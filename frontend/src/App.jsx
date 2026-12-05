import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  BookOpen,
  Bot,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  History,
  KeyRound,
  LogOut,
  Radio,
  RefreshCw,
  Shield,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { api, createSocketConnection } from "./api/client";
import CopilotDrawer from "./components/CopilotDrawer";
import NotificationBell from "./components/NotificationBell";
import NotificationPopupStack from "./components/NotificationPopupStack";
import CommandCenter from "./pages/CommandCenter";
import IncidentIntelligence from "./pages/IncidentIntelligence";
import RootCauseExplorer from "./pages/RootCauseExplorer";
import RunbookCenter from "./pages/RunbookCenter";
import RemediationApprovals from "./pages/RemediationApprovals";
import IncidentMemory from "./pages/IncidentMemory";
import MonitoringIntegrations from "./pages/MonitoringIntegrations";
import NotificationCenter from "./pages/NotificationCenter";
import LoginPage from "./pages/LoginPage";

const NAV_GROUPS = [
  {
    section: "Operations",
    items: [
      {
        id: "command",
        label: "Command Center",
        icon: Activity,
        subtitle: "Operational overview, failure impact simulator & real-time host telemetry",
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
        subtitle: "Service dependency topology & evidence-based RCA 2.0",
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
        subtitle: "RAG incident knowledge base, MTTD/MTTR analytics & audit trail",
      },
      {
        id: "integrations",
        label: "Monitoring & Registry",
        icon: Radio,
        subtitle: "Service registry, statistical anomaly detection & Prometheus/Alertmanager",
      },
      {
        id: "notifications",
        label: "Notification Center",
        icon: Bell,
        subtitle: "Role-based alerts, customer progress updates, preferences & history",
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
  const [analyticsData, setAnalyticsData] = useState(null);
  const [auditEvents, setAuditEvents] = useState([]);
  const [scenarios, setScenarios] = useState([]);
  const [failureModes, setFailureModes] = useState([]);
  const [integrationsData, setIntegrationsData] = useState(null);
  const [anomaliesData, setAnomaliesData] = useState(null);
  const [notificationsData, setNotificationsData] = useState({
    unread_count: 0,
    notifications: [],
    assigned_services: [],
  });
  const [notificationHistory, setNotificationHistory] = useState(null);
  const [notificationPrefs, setNotificationPrefs] = useState(null);
  const [accounts, setAccounts] = useState([]);

  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const [selectedIncidentDetail, setSelectedIncidentDetail] = useState(null);
  const [topology, setTopology] = useState({ nodes: [], edges: [] });

  const [wsConnected, setWsConnected] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(() =>
    Boolean(
      typeof window !== "undefined" &&
        (window.sessionStorage?.getItem("it_triage_token") ||
          window.sessionStorage?.getItem("it_triage_logged_in") === "true")
    )
  );
  const [operatorSession, setOperatorSession] = useState({
    username: "sre-operator",
    role: "sre",
    authenticated: false,
    require_auth: false,
  });
  const [loginUser, setLoginUser] = useState("sre-lead");
  const [loginPasscode, setLoginPasscode] = useState("");
  const [loginRole, setLoginRole] = useState("sre");
  const [loadError, setLoadError] = useState(null);
  const [toast, setToast] = useState(null);
  const [livePopups, setLivePopups] = useState([]);

  const operatorRef = useRef(operatorSession);
  const prefsRef = useRef(notificationPrefs);
  const seenPopupKeysRef = useRef(new Set());
  const initializedUserRef = useRef(null);

  useEffect(() => {
    operatorRef.current = operatorSession;
  }, [operatorSession]);

  useEffect(() => {
    prefsRef.current = notificationPrefs;
  }, [notificationPrefs]);

  const dismissPopup = useCallback((popupKey) => {
    setLivePopups((prev) => prev.filter((p) => p._popupKey !== popupKey));
  }, []);

  const enqueueLivePopup = useCallback(
    (notif) => {
      if (!notif || !notif.id) return;
      const key = `${notif.id}:${notif.updated_at || notif.created_at || "0"}:${notif.occurrence_count || 1}`;
      if (seenPopupKeysRef.current.has(key)) return;
      seenPopupKeysRef.current.add(key);

      const item = { ...notif, _popupKey: key };
      setLivePopups((prev) => [item, ...prev].slice(0, 4));
      setTimeout(() => dismissPopup(key), 8000);

      if (
        prefsRef.current?.preferences?.browser_push_enabled !== false &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        window.Notification.permission === "granted"
      ) {
        try {
          new window.Notification(notif.title || "IT Triage Notification", {
            body: notif.message,
            tag: notif.dedup_key || key,
          });
        } catch {
          // Ignore headless push errors
        }
      }
    },
    [dismissPopup]
  );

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
        anomRes,
        anaRes,
        meRes,
        notifRes,
        notifHistRes,
        notifPrefRes,
        acctRes,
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
        api.getTelemetryAnomalies().catch(() => null),
        api.getMemoryAnalytics().catch(() => null),
        api.getAuthMe ? api.getAuthMe().catch(() => null) : Promise.resolve(null),
        api.getNotifications ? api.getNotifications().catch(() => null) : Promise.resolve(null),
        api.getNotificationHistory ? api.getNotificationHistory().catch(() => null) : Promise.resolve(null),
        api.getNotificationPreferences ? api.getNotificationPreferences().catch(() => null) : Promise.resolve(null),
        api.getAuthAccounts ? api.getAuthAccounts().catch(() => null) : Promise.resolve(null),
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
      setFailureModes(scRes.failure_modes || []);
      setIntegrationsData(intRes);
      if (anomRes) setAnomaliesData(anomRes);
      if (anaRes) setAnalyticsData(anaRes);
      if (meRes) setOperatorSession(meRes);
      if (notifRes) {
        setNotificationsData(notifRes);
        const list = notifRes.notifications || [];
        const userKey = notifRes.username || meRes?.username || operatorRef.current.username;
        if (initializedUserRef.current !== userKey) {
          initializedUserRef.current = userKey;
          // Mark existing read items seen; pop the newest unread alert so user sees active state on switch/boot
          let poppedOne = false;
          for (const item of list) {
            const k = `${item.id}:${item.updated_at || item.created_at || "0"}:${item.occurrence_count || 1}`;
            if (!item.is_read && !poppedOne) {
              poppedOne = true;
              enqueueLivePopup(item);
            } else {
              seenPopupKeysRef.current.add(k);
            }
          }
        } else {
          // Any newly arrived/updated unread notifications trigger immediate live floating popups
          list
            .filter((n) => !n.is_read)
            .slice(0, 3)
            .reverse()
            .forEach((n) => enqueueLivePopup(n));
        }
      }
      if (notifHistRes) setNotificationHistory(notifHistRes);
      if (notifPrefRes) setNotificationPrefs(notifPrefRes);
      if (acctRes?.accounts) setAccounts(acctRes.accounts);

      setSelectedIncidentId((prev) => {
        if (prev) return prev;
        const firstActive = (incRes.incidents || []).find((i) => i.status !== "resolved");
        return firstActive?.id || incRes.incidents?.[0]?.id || null;
      });
    } catch (err) {
      setLoadError(err.message);
      showToast(err.message, "error");
    }
  }, [enqueueLivePopup]);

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
    if (isAuthenticated) {
      refreshAll();
    }
  }, [isAuthenticated, refreshAll]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (selectedIncidentId) {
      refreshSelectedIncident(selectedIncidentId);
    } else {
      api.getTopology().then(setTopology).catch(() => {});
    }
  }, [isAuthenticated, selectedIncidentId, refreshSelectedIncident]);

  useEffect(() => {
    if (!isAuthenticated) return;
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
      socket.on("notification_updated", (payload) => {
        api.getNotifications?.().then(setNotificationsData).catch(() => {});
        if (
          payload &&
          !payload.is_read &&
          payload.recipient_username === operatorRef.current.username
        ) {
          enqueueLivePopup(payload);
        }
      });
      socket.on("notification_created", (payload) => {
        api.getNotifications?.().then(setNotificationsData).catch(() => {});
        api.getNotificationHistory?.().then(setNotificationHistory).catch(() => {});
        if (payload?.recipient_username === operatorRef.current.username) {
          enqueueLivePopup(payload);
        }
      });
    } catch {
      setWsConnected(false);
    }
    const pollId = setInterval(refreshAll, 15000);
    return () => {
      clearInterval(pollId);
      if (socket) socket.disconnect();
    };
  }, [refreshAll, refreshSelectedIncident, selectedIncidentId, enqueueLivePopup]);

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

  if (!isAuthenticated) {
    return (
      <LoginPage
        onLoginSuccess={(res) => {
          seenPopupKeysRef.current.clear();
          initializedUserRef.current = null;
          setOperatorSession((prev) => ({
            ...prev,
            username: res.username,
            role: res.role,
            authenticated: true,
          }));
          setIsAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F8FF] text-[#1E293B] flex flex-col lg:flex-row">
      {/* Enterprise White Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E2E8F0] bg-white">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-[#E2E8F0]">
          <div className="w-9 h-9 rounded-xl bg-[#172554] flex items-center justify-center shadow-sm">
            <Shield className="w-4.5 h-4.5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-[#172554]">IT Triage</h1>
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
                          ? "bg-[#EFF6FF] text-[#172554] font-semibold border border-[#BFDBFE]"
                          : "text-[#64748B] hover:text-[#172554] hover:bg-[#F8FAFC] border border-transparent"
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
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FFFBEB] text-[#F59E0B] border border-[#FDE68A] tabular-nums">
                          {pendingApprovalsCount}
                        </span>
                      )}
                      {item.id === "incidents" && activeIncidentsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] tabular-nums">
                          {activeIncidentsCount}
                        </span>
                      )}
                      {item.id === "notifications" && (notificationsData?.unread_count || 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] tabular-nums">
                          {notificationsData.unread_count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[#E2E8F0] bg-[#FAFCFF]">
          <div className="p-3 rounded-xl bg-white border border-[#E2E8F0] space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#64748B] font-medium">Service Availability</span>
              <span className="font-mono font-semibold text-[#172554] tabular-nums">
                {healthyServices}/{totalServices} Healthy
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  healthyServices === totalServices ? "bg-[#16A34A]" : "bg-[#F59E0B]"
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
        <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-sm">
          <div className="max-w-[1560px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="lg:hidden w-8 h-8 rounded-lg bg-[#172554] flex items-center justify-center">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                  <span className="lg:hidden font-bold text-[#172554]">IT Triage</span>
                  <span className="hidden lg:inline font-medium text-[#64748B]">IT Triage</span>
                  <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span className="font-semibold text-[#172554] truncate">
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
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-[#FFFBEB] text-[#F59E0B] border border-[#FDE68A] hover:bg-[#FEF3C7] transition-colors"
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  {pendingApprovalsCount} Approval Pending
                </button>
              )}

              <NotificationBell
                notifications={notificationsData?.notifications || []}
                unreadCount={notificationsData?.unread_count || 0}
                role={operatorSession.role}
                onMarkRead={(id) =>
                  runAction(() => api.markNotificationRead(id))
                }
                onMarkAllRead={() =>
                  runAction(() => api.markAllNotificationsRead(), "All notifications marked as read")
                }
                onNavigateToIncident={(incId) => {
                  setSelectedIncidentId(incId);
                  setActivePage("incidents");
                }}
                onOpenCenter={() => setActivePage("notifications")}
              />

              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#142B4A] border border-[#E2E8F0] transition-colors"
                title="Operator Session & RBAC Role"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#0D9488]" />
                <span className="hidden md:inline font-mono text-[11px]">
                  {operatorSession.username} ({operatorSession.role?.toUpperCase()})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setCopilotOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs transition-colors"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>AI Copilot</span>
              </button>

              <button
                type="button"
                disabled={busyAction}
                onClick={() =>
                  runAction(() => api.probeServices(), "Probed all 7 monitored services")
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-[#F8FAFC] text-[#172554] border border-[#E2E8F0] disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#2563EB] ${busyAction ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">Probe Fleet</span>
              </button>
            </div>
          </div>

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
                      ? "bg-[#EFF6FF] text-[#172554] font-semibold border border-[#BFDBFE]"
                      : "text-[#64748B] hover:text-[#172554] hover:bg-[#F8FAFC]"
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${active ? "text-[#2563EB]" : "text-[#64748B]"}`} />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {loadError && !overview && (
          <div className="max-w-[1560px] w-full mx-auto px-4 sm:px-6 pt-4">
            <div className="p-4 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#DC2626] text-xs flex items-center justify-between">
              <span>Unable to reach IT Triage backend API: {loadError}</span>
              <button
                type="button"
                onClick={refreshAll}
                className="px-3 py-1 rounded-md bg-white border border-[#FECACA] font-semibold"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm">
            <div
              className={`px-4 py-3 rounded-xl text-xs font-medium border shadow-lg flex items-center gap-2.5 bg-white ${
                toast.type === "error"
                  ? "border-[#FECACA] text-[#DC2626]"
                  : "border-[#BFDBFE] text-[#172554]"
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
                className="text-[#64748B] hover:text-[#172554]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 max-w-[1560px] w-full mx-auto px-4 sm:px-6 py-6">
          {activePage === "command" && (
            <CommandCenter
              overview={overview}
              scenarios={scenarios}
              failureModes={failureModes}
              busyAction={busyAction}
              onPreviewImpact={(serviceSlug, failureMode) =>
                api.previewFailureImpact(serviceSlug, failureMode)
              }
              onTriggerCustomSim={async (serviceSlug, failureMode, autoPipeline) => {
                const res = await runAction(
                  () => api.triggerCustomSimulation(serviceSlug, failureMode, autoPipeline),
                  `Simulated ${failureMode} on ${serviceSlug}`
                );
                if (res?.incident_id) setSelectedIncidentId(res.incident_id);
              }}
              onTriggerScenario={async (scenario, autoPipeline) => {
                const res = await runAction(
                  () => api.triggerScenario(scenario, autoPipeline),
                  `Triggered scenario '${scenario}'`
                );
                if (res?.incident_id) setSelectedIncidentId(res.incident_id);
              }}
              onResetSimulation={() =>
                runAction(() => api.resetSimulation(), "Simulated faults reset cleanly")
              }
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
              onOpenCopilot={() => setCopilotOpen(true)}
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
              analytics={analyticsData}
              runbooks={runbooks}
              auditEvents={auditEvents}
              onSearchMemory={(q) => api.searchMemories(q)}
            />
          )}

          {activePage === "integrations" && (
            <MonitoringIntegrations
              integrationsData={integrationsData}
              anomaliesData={anomaliesData}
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

          {activePage === "notifications" && (
            <NotificationCenter
              operatorSession={operatorSession}
              notificationsData={notificationsData}
              historyData={notificationHistory}
              preferencesData={notificationPrefs}
              services={services}
              busyAction={busyAction}
              onMarkRead={(id) => runAction(() => api.markNotificationRead(id))}
              onMarkAllRead={() =>
                runAction(() => api.markAllNotificationsRead(), "Marked all notifications read")
              }
              onSavePreferences={(prefs) =>
                runAction(
                  () => api.updateNotificationPreferences(prefs),
                  "Notification preferences updated"
                )
              }
              onReportIssue={async (payload) => {
                const res = await runAction(
                  () => api.reportUserIssue(payload),
                  "Issue reported — real-time progress notifications active"
                );
                if (res?.incident_id) setSelectedIncidentId(res.incident_id);
              }}
              onNavigateToIncident={(incId) => {
                setSelectedIncidentId(incId);
                setActivePage("incidents");
              }}
            />
          )}
        </main>
      </div>

      <CopilotDrawer
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        selectedIncident={selectedIncidentDetail}
        onAskCopilot={(q, incId) => api.askCopilot(q, incId)}
      />

      <NotificationPopupStack
        popups={livePopups}
        onDismiss={dismissPopup}
        onMarkRead={(id) => runAction(() => api.markNotificationRead(id))}
        onNavigateToIncident={(incId) => {
          setSelectedIncidentId(incId);
          setActivePage("incidents");
        }}
      />

      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Operator Session Sign In"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#E2E8F0] shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-sm font-bold text-[#142B4A]">Operator Session & RBAC</h3>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="p-1 rounded-lg hover:bg-[#F1F5F9] text-[#64748B]"
                aria-label="Close session modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-[#64748B] bg-[#F8FAFC] p-3 rounded-xl border border-[#E2E8F0] space-y-1">
              <div>
                Active Identity:{" "}
                <span className="font-mono font-semibold text-[#142B4A]">
                  {operatorSession.username}
                </span>
              </div>
              <div>
                Assigned Role:{" "}
                <span className="font-mono font-semibold text-[#2563EB]">
                  {operatorSession.role}
                </span>
                {" · "}
                Auth Enforcement:{" "}
                <span className="font-mono">
                  {operatorSession.require_auth ? "Strict Bearer Required" : "Dev Bypass / Optional Token"}
                </span>
              </div>
            </div>

            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const res = await api.loginOperator({
                    username: loginUser,
                    password: loginPasscode,
                    role: loginRole,
                  });
                  window.sessionStorage?.setItem("it_triage_token", res.token);
                  setOperatorSession((prev) => ({
                    ...prev,
                    username: res.username,
                    role: res.role,
                    authenticated: true,
                  }));
                  setAuthModalOpen(false);
                  showToast(`Signed in as ${res.username} (${res.role})`, "success");
                  refreshAll();
                } catch (err) {
                  showToast(err.message, "error");
                }
              }}
            >
              <div>
                <label className="block text-xs font-medium text-[#142B4A] mb-1">
                  Operator Username
                </label>
                <input
                  type="text"
                  required
                  value={loginUser}
                  onChange={(e) => setLoginUser(e.target.value)}
                  className="enterprise-input w-full px-3 py-2 text-xs"
                  placeholder="sre-lead"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#142B4A] mb-1">
                  Role
                </label>
                <select
                  value={loginRole}
                  onChange={(e) => setLoginRole(e.target.value)}
                  className="enterprise-input w-full px-3 py-2 text-xs"
                >
                  <option value="user">User / Customer (Reported Issue Updates)</option>
                  <option value="developer">Developer / IT Engineer (Assigned Technical Alerts)</option>
                  <option value="sre">SRE Operator (Investigate, Execute)</option>
                  <option value="admin">Admin (System-Wide Alerts &amp; Approvals)</option>
                  <option value="viewer">Viewer (Read-Only)</option>
                </select>
              </div>
              {accounts.length > 0 && (
                <div>
                  <div className="text-[11px] font-medium text-[#64748B] mb-1.5">
                    Quick Switch Seeded Account:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {accounts.map((acc) => (
                      <button
                        key={acc.username}
                        type="button"
                        onClick={() => {
                          setLoginUser(acc.username);
                          setLoginRole(acc.role);
                        }}
                        className="px-2 py-1 rounded-md text-[10px] font-mono bg-[#F1F5F9] hover:bg-[#EFF6FF] text-[#142B4A] border border-[#E2E8F0]"
                      >
                        {acc.username} ({acc.role})
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[#142B4A] mb-1">
                  Passcode (if configured via OPERATOR_PASSCODE)
                </label>
                <input
                  type="password"
                  value={loginPasscode}
                  onChange={(e) => setLoginPasscode(e.target.value)}
                  className="enterprise-input w-full px-3 py-2 text-xs"
                  placeholder="Optional in local mode"
                />
              </div>
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    window.sessionStorage?.removeItem("it_triage_token");
                    window.sessionStorage?.removeItem("it_triage_logged_in");
                    seenPopupKeysRef.current.clear();
                    initializedUserRef.current = null;
                    setAuthModalOpen(false);
                    setIsAuthenticated(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2] border border-[#FECACA]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white"
                >
                  Issue Session Token
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
