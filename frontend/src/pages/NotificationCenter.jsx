import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ExternalLink,
  History,
  Send,
  Settings,
  ShieldAlert,
  Sliders,
  Terminal,
  Wrench,
} from "lucide-react";
import { SeverityBadge, StatusBadge, formatUtcTime } from "../components/Badges";

const ROLE_TABS = {
  user: [
    { id: "all", label: "All Updates" },
    { id: "reported", label: "My Reported Issues" },
    { id: "investigation", label: "Investigation Progress" },
    { id: "resolution", label: "Resolution Progress" },
    { id: "resolved", label: "Resolved Issues" },
    { id: "history", label: "History" },
    { id: "preferences", label: "Preferences" },
  ],
  developer: [
    { id: "all", label: "All Alerts" },
    { id: "errors", label: "Technical Errors & Failures" },
    { id: "critical", label: "Critical Alerts" },
    { id: "assigned", label: "Assigned Incidents" },
    { id: "rca", label: "RCA Findings" },
    { id: "actions", label: "Required Actions" },
    { id: "history", label: "History" },
    { id: "preferences", label: "Preferences" },
  ],
  admin: [
    { id: "all", label: "All System Alerts" },
    { id: "critical_sys", label: "Critical System Alerts" },
    { id: "infra", label: "Infrastructure & Integrations" },
    { id: "unresolved", label: "Unresolved Incidents" },
    { id: "failures", label: "Remediation Failures" },
    { id: "security", label: "Security Events" },
    { id: "history", label: "History" },
    { id: "preferences", label: "Preferences" },
  ],
};

function matchesRoleFilter(notification, roleKey, tab) {
  if (tab === "all") return true;
  const ev = notification.event_type || "";
  if (roleKey === "user") {
    if (tab === "reported") return ["issue_reported", "issue_detected", "issue_reoccurred"].includes(ev);
    if (tab === "investigation") return ["investigation_started", "root_cause_identified"].includes(ev);
    if (tab === "resolution") return ["remediation_started", "verification_pending", "resolution_failed", "additional_investigation_required"].includes(ev);
    if (tab === "resolved") return ev === "issue_resolved";
  } else if (roleKey === "developer") {
    if (tab === "errors") return ["technical_alert", "runbook_verification_failed"].includes(ev);
    if (tab === "critical") return notification.severity === "P1" || notification.priority === "critical";
    if (tab === "assigned") return ["remediation_started", "verification_pending", "remediation_succeeded", "runbook_verification_passed", "technical_alert"].includes(ev);
    if (tab === "rca") return ev === "root_cause_identified";
    if (tab === "actions") return ["remediation_required", "additional_investigation_required", "remediation_failed", "remediation_rolled_back", "contract_rejected", "runbook_verification_failed"].includes(ev);
  } else {
    if (tab === "critical_sys") return ["admin_critical_infra", "multi_service_outage", "repeated_incidents", "verification_completed"].includes(ev);
    if (tab === "infra") return ["monitoring_integration_failure", "multi_service_outage", "admin_critical_infra"].includes(ev);
    if (tab === "unresolved") return notification.incident_status && notification.incident_status !== "resolved";
    if (tab === "failures") return ["remediation_failed", "remediation_rolled_back", "remediation_rejected", "remediation_approval_required"].includes(ev);
    if (tab === "security") return ev === "security_event";
  }
  return true;
}

export default function NotificationCenter({
  operatorSession,
  notificationsData,
  historyData,
  preferencesData,
  services,
  busyAction,
  onMarkRead,
  onMarkAllRead,
  onSavePreferences,
  onReportIssue,
  onNavigateToIncident,
}) {
  const effectiveRole =
    operatorSession?.role === "user"
      ? "user"
      : operatorSession?.role === "admin"
        ? "admin"
        : "developer";

  const tabs = ROLE_TABS[effectiveRole] || ROLE_TABS.developer;
  const [activeTab, setActiveTab] = useState("all");
  const [issueForm, setIssueForm] = useState({
    service_slug: "payment-service",
    severity: "P2",
    title: "",
    description: "",
  });
  const [prefDraft, setPrefDraft] = useState(null);
  const [pushPermission, setPushPermission] = useState(
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported"
  );

  const prefs = prefDraft || preferencesData?.preferences || {
    in_app_enabled: true,
    browser_push_enabled: true,
    email_enabled: false,
    email_address: "",
    min_severity: "P4",
    notify_on_investigation: true,
    notify_on_remediation: true,
    notify_on_resolution: true,
  };

  const notifications = notificationsData?.notifications || [];
  const historyList = historyData?.history || notifications;
  const unreadCount = notificationsData?.unread_count || 0;
  const assignedServices = notificationsData?.assigned_services || [];

  const filteredItems = useMemo(() => {
    const source = activeTab === "history" ? historyList : notifications;
    return source.filter((n) => matchesRoleFilter(n, effectiveRole, activeTab));
  }, [activeTab, historyList, notifications, effectiveRole]);

  const handleEnablePush = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPushPermission("unsupported");
      return;
    }
    const res = await window.Notification.requestPermission();
    setPushPermission(res);
  };

  const handleSubmitReport = async (e) => {
    e.preventDefault();
    if (!issueForm.title.trim()) return;
    await onReportIssue(issueForm);
    setIssueForm((prev) => ({ ...prev, title: "", description: "" }));
  };

  return (
    <div className="space-y-5">
      {/* Role Header Banner */}
      <div className="enterprise-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#2563EB]" />
            <h2 className="text-base font-semibold text-[#142B4A]">
              Notification Center —{" "}
              {effectiveRole === "user"
                ? "Customer Issue Updates"
                : effectiveRole === "admin"
                  ? "Administrator Command Alerts"
                  : "Developer & SRE Technical Inbox"}
            </h2>
            <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] font-mono text-[10px] font-bold">
              {operatorSession?.username} · {operatorSession?.role?.toUpperCase()}
            </span>
          </div>
          <p className="text-xs text-[#64748B] mt-1">
            {effectiveRole === "user"
              ? "Private real-time status notifications for issues you reported or are associated with."
              : effectiveRole === "admin"
                ? "System-wide critical infrastructure alerts, remediation failures, rollbacks, and security events."
                : `Technical faults, RCA findings, and required remediation actions for your assigned services${
                    assignedServices.length ? `: ${assignedServices.join(", ")}` : ""
                  }.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="px-3 py-1.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] font-mono text-xs text-[#142B4A]">
            Unread: <strong className="text-[#DC2626]">{unreadCount}</strong>
          </span>
          {unreadCount > 0 && (
            <button
              type="button"
              disabled={busyAction}
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark All Read
            </button>
          )}
        </div>
      </div>

      {/* Role-Specific Issue Reporter for Users */}
      {effectiveRole === "user" && (
        <div className="enterprise-card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Send className="w-4 h-4 text-[#0D9488]" />
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Report an Issue &amp; Subscribe to Automatic Progress Updates
            </h3>
          </div>
          <form onSubmit={handleSubmitReport} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <select
              aria-label="Affected service"
              value={issueForm.service_slug}
              onChange={(e) => setIssueForm((p) => ({ ...p, service_slug: e.target.value }))}
              className="enterprise-input md:col-span-3 px-3 py-2 text-xs"
            >
              {(services || []).map((s) => (
                <option key={s.id} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Issue urgency"
              value={issueForm.severity}
              onChange={(e) => setIssueForm((p) => ({ ...p, severity: e.target.value }))}
              className="enterprise-input md:col-span-2 px-3 py-2 text-xs"
            >
              <option value="P1">P1 — Critical</option>
              <option value="P2">P2 — High</option>
              <option value="P3">P3 — Medium</option>
              <option value="P4">P4 — Low</option>
            </select>
            <input
              type="text"
              required
              value={issueForm.title}
              onChange={(e) => setIssueForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="Brief summary (e.g. Checkout payment fails with timeout)"
              className="enterprise-input md:col-span-4 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={busyAction}
              className="md:col-span-3 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0D9488] hover:bg-[#0F766E] text-white disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              Submit Issue Report
            </button>
          </form>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[#E2E8F0] pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              activeTab === t.id
                ? "bg-[#EFF6FF] text-[#142B4A] border border-[#BFDBFE] font-semibold"
                : "text-[#64748B] hover:bg-white hover:text-[#142B4A]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Preferences Panel */}
      {activeTab === "preferences" ? (
        <div className="enterprise-card p-5 space-y-4 max-w-2xl">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#2563EB]" />
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Notification Channel &amp; Filter Preferences
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <span>In-App Real-Time Notifications (WebSocket + History)</span>
              <input
                type="checkbox"
                checked={!!prefs.in_app_enabled}
                onChange={(e) => setPrefDraft({ ...prefs, in_app_enabled: e.target.checked })}
              />
            </label>

            <div className="flex items-center justify-between p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
              <div>
                <div>Browser Push Notifications</div>
                <div className="text-[11px] text-[#64748B]">
                  Browser permission: <span className="font-mono">{pushPermission}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {pushPermission === "default" && (
                  <button
                    type="button"
                    onClick={handleEnablePush}
                    className="px-2.5 py-1 rounded bg-[#EFF6FF] text-[#2563EB] font-semibold text-[11px]"
                  >
                    Allow Browser Push
                  </button>
                )}
                <input
                  type="checkbox"
                  checked={!!prefs.browser_push_enabled}
                  onChange={(e) => setPrefDraft({ ...prefs, browser_push_enabled: e.target.checked })}
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div>Email Notifications</div>
                  <div className="text-[11px] text-[#64748B]">
                    SMTP Status:{" "}
                    <span className="font-mono font-semibold">
                      {preferencesData?.smtp_configured ? "Configured" : "Not configured on server"}
                    </span>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={!!prefs.email_enabled}
                  onChange={(e) => setPrefDraft({ ...prefs, email_enabled: e.target.checked })}
                />
              </div>
              <input
                type="email"
                value={prefs.email_address || ""}
                onChange={(e) => setPrefDraft({ ...prefs, email_address: e.target.value })}
                placeholder="operator@company.com"
                className="enterprise-input w-full px-3 py-1.5 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                <label className="block font-medium text-[#142B4A] mb-1">Minimum Severity</label>
                <select
                  value={prefs.min_severity || "P4"}
                  onChange={(e) => setPrefDraft({ ...prefs, min_severity: e.target.value })}
                  className="enterprise-input w-full px-2.5 py-1.5 text-xs"
                >
                  <option value="P1">P1 Only (Critical)</option>
                  <option value="P2">P1–P2 (High &amp; Critical)</option>
                  <option value="P3">P1–P3 (Medium+)</option>
                  <option value="P4">P1–P4 (All)</option>
                </select>
              </div>
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
                <label className="flex items-center justify-between">
                  <span>Investigation updates</span>
                  <input
                    type="checkbox"
                    checked={!!prefs.notify_on_investigation}
                    onChange={(e) => setPrefDraft({ ...prefs, notify_on_investigation: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between">
                  <span>Remediation progress</span>
                  <input
                    type="checkbox"
                    checked={!!prefs.notify_on_remediation}
                    onChange={(e) => setPrefDraft({ ...prefs, notify_on_remediation: e.target.checked })}
                  />
                </label>
                <label className="flex items-center justify-between">
                  <span>Resolution confirmations</span>
                  <input
                    type="checkbox"
                    checked={!!prefs.notify_on_resolution}
                    onChange={(e) => setPrefDraft({ ...prefs, notify_on_resolution: e.target.checked })}
                  />
                </label>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busyAction}
            onClick={async () => {
              await onSavePreferences(prefs);
              setPrefDraft(null);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white"
          >
            <Settings className="w-3.5 h-3.5" />
            Save Notification Preferences
          </button>
        </div>
      ) : (
        /* Notifications List */
        <div className="space-y-3">
          {filteredItems.length === 0 ? (
            <div className="enterprise-card py-12 text-center text-xs text-[#64748B]">
              No notifications in this category yet.
            </div>
          ) : (
            filteredItems.map((n) => {
              const tech = n.technical_details || {};
              const hasTech = effectiveRole !== "user" && Object.keys(tech).length > 0;
              return (
                <div
                  key={n.id}
                  className={`enterprise-card p-4 space-y-2.5 transition-all ${
                    n.is_read ? "opacity-85" : "border-l-4 border-l-[#2563EB]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.is_read && (
                        <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] font-mono text-[10px] font-bold">
                          UNREAD
                        </span>
                      )}
                      <SeverityBadge severity={n.severity} />
                      <span className="px-2 py-0.5 rounded bg-[#F1F5F9] text-[#475569] font-mono text-[10px]">
                        {n.event_type}
                      </span>
                      {n.incident_code && (
                        <span className="font-mono text-xs font-bold text-[#142B4A]">
                          {n.incident_code}
                        </span>
                      )}
                      {n.incident_status && <StatusBadge status={n.incident_status} />}
                      {n.occurrence_count > 1 && (
                        <span className="px-2 py-0.5 rounded bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] font-mono text-[10px] font-bold">
                          Deduplicated x{n.occurrence_count}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px] font-mono text-[#64748B]">
                      <span>{formatUtcTime(n.updated_at || n.created_at)}</span>
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(n.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[#2563EB] border border-[#E2E8F0] font-sans font-semibold"
                        >
                          <Check className="w-3 h-3" />
                          Mark Read
                        </button>
                      )}
                      {n.incident_id && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.is_read) onMarkRead(n.id);
                            onNavigateToIncident(n.incident_id);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#142B4A] hover:bg-[#1E3A5F] text-white font-sans font-semibold"
                        >
                          View Incident
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="text-sm font-semibold text-[#142B4A]">{n.title}</div>
                  <p className="text-xs text-[#1E293B]">{n.message}</p>

                  {hasTech && (
                    <div className="surface-subtle p-3 space-y-2 text-[11px]">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                        <div>
                          <span className="font-semibold text-[#64748B]">Service:</span>{" "}
                          <span className="font-mono text-[#142B4A]">
                            {tech.service_name} ({tech.service_slug || n.service_slug})
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#64748B]">Affected:</span>{" "}
                          <span className="font-mono text-[#142B4A]">
                            {(tech.affected_services || []).join(", ") || "—"}
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#64748B]">Channels:</span>{" "}
                          <span className="font-mono text-[#0D9488]">
                            in-app: {n.delivery_channels?.in_app || n.delivery_status} · email:{" "}
                            {n.delivery_channels?.email || "disabled"}
                          </span>
                        </div>
                      </div>
                      {tech.root_cause_findings && (
                        <div className="text-[#142B4A]">
                          <span className="font-semibold text-[#2563EB]">RCA Finding:</span>{" "}
                          {tech.root_cause_findings}
                        </div>
                      )}
                      {tech.relevant_logs?.length > 0 && (
                        <div className="font-mono text-[10px] bg-white border border-[#E2E8F0] rounded p-2 text-[#475569] space-y-0.5">
                          <div className="font-semibold text-[#142B4A] flex items-center gap-1 mb-1">
                            <Terminal className="w-3 h-3" /> Diagnostic Logs
                          </div>
                          {tech.relevant_logs.slice(0, 3).map((lg, idx) => (
                            <div key={idx} className="truncate">
                              {lg}
                            </div>
                          ))}
                        </div>
                      )}
                      {tech.recommended_investigation_steps?.length > 0 && (
                        <div className="text-[#0D9488]">
                          <span className="font-semibold">Recommended Steps:</span>{" "}
                          {tech.recommended_investigation_steps.join(" · ")}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
