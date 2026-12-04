import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  Bell,
  BrainCircuit,
  Filter,
  Plus,
  Search,
  ShieldAlert,
} from "lucide-react";
import { SeverityBadge, StatusBadge, formatUtcTime } from "../components/Badges";

export default function IncidentIntelligence({
  incidents,
  alerts,
  services,
  selectedIncidentId,
  selectedIncidentDetail,
  onSelectIncident,
  onInvestigate,
  onEscalate,
  onIngestAlert,
  onAcknowledgeAlert,
  onNavigateToRca,
  busyAction,
}) {
  const [sevFilter, setSevFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [hoursFilter, setHoursFilter] = useState("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [showNewAlertModal, setShowNewAlertModal] = useState(false);

  const [newAlert, setNewAlert] = useState({
    source: "Prometheus",
    service_slug: "payment-api",
    severity: "P2",
    alert_type: "api_latency",
    title: "Payment API P99 Latency > 900ms",
    description: "Synthetic & ingress latency breached 900ms threshold.",
  });

  const filteredIncidents = useMemo(() => {
    const now = Date.now();
    return (incidents || []).filter((inc) => {
      if (sevFilter !== "all" && inc.severity !== sevFilter) return false;
      if (statusFilter !== "all" && inc.status !== statusFilter) return false;
      if (
        serviceFilter !== "all" &&
        inc.primary_service_slug !== serviceFilter &&
        !(inc.affected_services || []).includes(serviceFilter)
      ) {
        return false;
      }
      if (hoursFilter !== "all") {
        const hrs = Number(hoursFilter);
        const ageHrs = (now - new Date(inc.created_at).getTime()) / 3600000;
        if (ageHrs > hrs) return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const match =
          inc.code.toLowerCase().includes(q) ||
          inc.title.toLowerCase().includes(q) ||
          (inc.root_cause_summary || "").toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [incidents, sevFilter, statusFilter, serviceFilter, hoursFilter, searchTerm]);

  const handleSubmitAlert = async (e) => {
    e.preventDefault();
    await onIngestAlert(newAlert);
    setShowNewAlertModal(false);
  };

  return (
    <div className="space-y-5">
      {/* Header & Filter Bar */}
      <div className="glass-panel p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Incident Intelligence & Alert Correlation
            </h2>
            <p className="text-xs text-slate-400">
              Automatic deduplication, topology-aware alert grouping, and lifecycle triage (P1–P4)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewAlertModal((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white"
          >
            <Plus className="w-4 h-4" />
            Ingest Alert
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search code, title, RCA..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-[#090D16] border border-[#242E49] text-slate-200 text-xs rounded-lg pl-8 pr-3 py-2 focus:outline-none focus:border-violet-500"
            />
          </div>

          <select
            aria-label="Filter by severity"
            value={sevFilter}
            onChange={(e) => setSevFilter(e.target.value)}
            className="bg-[#090D16] border border-[#242E49] text-slate-200 text-xs rounded-lg px-3 py-2"
          >
            <option value="all">All Severities (P1–P4)</option>
            <option value="P1">P1 – Critical</option>
            <option value="P2">P2 – High</option>
            <option value="P3">P3 – Medium</option>
            <option value="P4">P4 – Low</option>
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="bg-[#090D16] border border-[#242E49] text-slate-200 text-xs rounded-lg px-3 py-2"
          >
            <option value="all">All Statuses</option>
            <option value="open">Open</option>
            <option value="investigating">Investigating</option>
            <option value="awaiting_approval">Awaiting Approval</option>
            <option value="remediating">Remediating</option>
            <option value="resolved">Resolved</option>
            <option value="escalated">Escalated</option>
          </select>

          <select
            aria-label="Filter by service"
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            className="bg-[#090D16] border border-[#242E49] text-slate-200 text-xs rounded-lg px-3 py-2"
          >
            <option value="all">All Services</option>
            {(services || []).map((svc) => (
              <option key={svc.id} value={svc.slug}>
                {svc.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by time range"
            value={hoursFilter}
            onChange={(e) => setHoursFilter(e.target.value)}
            className="bg-[#090D16] border border-[#242E49] text-slate-200 text-xs rounded-lg px-3 py-2"
          >
            <option value="all">All Time</option>
            <option value="1">Last 1 hour</option>
            <option value="6">Last 6 hours</option>
            <option value="24">Last 24 hours</option>
          </select>
        </div>
      </div>

      {/* Custom Alert Ingestion Form */}
      {showNewAlertModal && (
        <form
          onSubmit={handleSubmitAlert}
          className="glass-panel p-4 border-violet-500/40 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-violet-300">
              Send Live Monitoring Alert (Auto-Deduplicated & Correlated)
            </h3>
            <button
              type="button"
              onClick={() => setShowNewAlertModal(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={newAlert.service_slug}
              onChange={(e) => setNewAlert({ ...newAlert, service_slug: e.target.value })}
              className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
            >
              {(services || []).map((s) => (
                <option key={s.id} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              value={newAlert.severity}
              onChange={(e) => setNewAlert({ ...newAlert, severity: e.target.value })}
              className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
            >
              <option value="P1">P1 – Critical</option>
              <option value="P2">P2 – High</option>
              <option value="P3">P3 – Medium</option>
              <option value="P4">P4 – Low</option>
            </select>
            <select
              value={newAlert.alert_type}
              onChange={(e) => setNewAlert({ ...newAlert, alert_type: e.target.value })}
              className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
            >
              <option value="api_latency">api_latency</option>
              <option value="high_cpu">high_cpu</option>
              <option value="high_memory">high_memory</option>
              <option value="disk_exhaustion">disk_exhaustion</option>
              <option value="database_connection_failure">database_connection_failure</option>
              <option value="error_spike">error_spike</option>
              <option value="container_failure">container_failure</option>
              <option value="service_unavailable">service_unavailable</option>
            </select>
            <input
              type="text"
              value={newAlert.source}
              onChange={(e) => setNewAlert({ ...newAlert, source: e.target.value })}
              placeholder="Source (e.g. Prometheus)"
              className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newAlert.title}
              onChange={(e) => setNewAlert({ ...newAlert, title: e.target.value })}
              placeholder="Alert title"
              className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
            />
            <input
              type="text"
              required
              value={newAlert.description}
              onChange={(e) => setNewAlert({ ...newAlert, description: e.target.value })}
              placeholder="Alert description"
              className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyAction}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white"
            >
              Submit Alert to Pipeline
            </button>
          </div>
        </form>
      )}

      {/* Split Workspace: Incidents List + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Correlated Incidents Table */}
        <div className="glass-panel p-4 xl:col-span-5 space-y-2.5 max-h-[580px] overflow-y-auto">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Correlated Incidents ({filteredIncidents.length})
            </h3>
            <Filter className="w-3.5 h-3.5 text-slate-500" />
          </div>

          {filteredIncidents.map((inc) => {
            const active = selectedIncidentId === inc.id;
            return (
              <button
                key={inc.id}
                type="button"
                onClick={() => onSelectIncident(inc.id)}
                className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                  active
                    ? "bg-violet-500/10 border-violet-500/50"
                    : "bg-[#090C15] border-[#1A2237] hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-violet-300">
                      {inc.code}
                    </span>
                    <SeverityBadge severity={inc.severity} />
                  </div>
                  <StatusBadge status={inc.status} />
                </div>
                <p className="text-xs font-semibold text-slate-100 mt-2">{inc.title}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-slate-400">
                  <span>
                    Affected: {(inc.affected_services || []).join(", ") || "—"}
                  </span>
                  <span>{inc.alert_count} alert(s)</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Incident Deep Inspector */}
        <div className="glass-panel p-5 xl:col-span-7 space-y-4">
          {!selectedIncidentDetail ? (
            <div className="py-16 text-center text-sm text-slate-400">
              Select an incident on the left to inspect correlated alerts, affected services, and timeline.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1E263D] pb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-bold text-violet-300">
                      {selectedIncidentDetail.code}
                    </span>
                    <SeverityBadge severity={selectedIncidentDetail.severity} />
                    <StatusBadge status={selectedIncidentDetail.status} />
                    {selectedIncidentDetail.lifecycle_stage && (
                      <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-blue-500/15 text-blue-300 border border-blue-500/30">
                        {selectedIncidentDetail.lifecycle_stage}
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-100 mt-1.5">
                    {selectedIncidentDetail.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Primary candidate:{" "}
                    <span className="text-slate-200 font-medium">
                      {selectedIncidentDetail.primary_service_name || "Pending RCA"}
                    </span>{" "}
                    · Affected:{" "}
                    {(selectedIncidentDetail.affected_services || []).join(", ")} · RCA:{" "}
                    <span className="font-mono text-slate-200">
                      {selectedIncidentDetail.root_cause_status || "pending"}
                    </span>{" "}
                    · Remediation:{" "}
                    <span className="font-mono text-slate-200">
                      {selectedIncidentDetail.remediation_status || "none"}
                    </span>{" "}
                    · Verification:{" "}
                    <span className="font-mono text-slate-200">
                      {selectedIncidentDetail.verification_status || "pending"}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onInvestigate(selectedIncidentDetail.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
                  >
                    <BrainCircuit className="w-3.5 h-3.5" />
                    Run AI Investigation
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToRca(selectedIncidentDetail.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/30"
                  >
                    Open RCA Explorer
                  </button>
                  {selectedIncidentDetail.status !== "resolved" &&
                    selectedIncidentDetail.status !== "escalated" && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onEscalate(selectedIncidentDetail.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Escalate
                      </button>
                    )}
                </div>
              </div>

              {/* Correlated Alerts */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Correlated Alerts ({(selectedIncidentDetail.alerts || []).length})
                </h4>
                <div className="space-y-2">
                  {(selectedIncidentDetail.alerts || []).map((al) => (
                    <div
                      key={al.id}
                      className="p-3 rounded-lg bg-[#090C15] border border-[#1A2237] flex items-start justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <SeverityBadge severity={al.severity} />
                          <span className="text-xs font-semibold text-slate-100">
                            {al.title}
                          </span>
                          {al.duplicate_count > 1 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
                              deduped x{al.duplicate_count}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">{al.description}</p>
                        <div className="text-[11px] text-slate-500 mt-1 font-mono">
                          Source: {al.source} · Service: {al.service_name} ·{" "}
                          {formatUtcTime(al.last_seen_at)}
                        </div>
                      </div>
                      <StatusBadge status={al.status} />
                    </div>
                  ))}
                </div>
              </div>

              {/* Incident Timeline */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Lifecycle History
                </h4>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(selectedIncidentDetail.timeline || []).map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-3 text-xs p-2.5 rounded-lg bg-[#090C15] border border-[#161D30]"
                    >
                      <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 font-mono text-[10px] uppercase shrink-0">
                        {item.stage}
                      </span>
                      <span className="text-slate-200 flex-1">{item.message}</span>
                      <span className="text-[11px] text-slate-500 font-mono shrink-0">
                        {formatUtcTime(item.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Raw Alert Stream Table */}
      <div className="glass-panel p-5">
        <div className="flex items-center gap-2 mb-3">
          <Bell className="w-4 h-4 text-blue-400" />
          <h3 className="text-sm font-semibold text-slate-100">
            Live Alert Stream & Deduplication Ledger
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase text-slate-400 border-b border-[#1E263D]">
              <tr>
                <th className="py-2 pr-3">Severity</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2 pr-3">Service</th>
                <th className="py-2 pr-3">Title & Description</th>
                <th className="py-2 pr-3">Duplicates</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#171F33]">
              {(alerts || []).slice(0, 15).map((al) => (
                <tr key={al.id} className="hover:bg-[#0D1220]">
                  <td className="py-2.5 pr-3">
                    <SeverityBadge severity={al.severity} />
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-300">{al.source}</td>
                  <td className="py-2.5 pr-3 text-slate-200">{al.service_name}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-slate-100">{al.title}</div>
                    <div className="text-slate-400 text-[11px] line-clamp-1">
                      {al.description}
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-violet-300">
                    x{al.duplicate_count}
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={al.status} />
                      {onAcknowledgeAlert &&
                        al.status !== "resolved" &&
                        al.status !== "acknowledged" && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => onAcknowledgeAlert(al.id)}
                            className="px-2 py-0.5 rounded text-[10px] font-medium bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30"
                          >
                            Ack
                          </button>
                        )}
                    </div>
                  </td>
                  <td className="py-2.5 font-mono text-slate-400">
                    {formatUtcTime(al.last_seen_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
