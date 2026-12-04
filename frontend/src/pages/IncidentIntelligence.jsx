import React, { useMemo, useState } from "react";
import {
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
      {/* Header & Multi-Criteria Filter Bar */}
      <div className="enterprise-card p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#142B4A]">
              Incident Intelligence &amp; Alert Correlation
            </h2>
            <p className="text-xs text-[#64748B]">
              Automatic deduplication, topology-aware alert grouping, and lifecycle triage (P1–P4)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewAlertModal((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            Ingest Alert
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search ID, title, RCA..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="enterprise-input w-full text-xs pl-8 pr-3 py-2"
            />
          </div>

          <select
            aria-label="Filter by severity"
            value={sevFilter}
            onChange={(e) => setSevFilter(e.target.value)}
            className="enterprise-input text-xs px-3 py-2"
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
            className="enterprise-input text-xs px-3 py-2"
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
            className="enterprise-input text-xs px-3 py-2"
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
            className="enterprise-input text-xs px-3 py-2"
          >
            <option value="all">All Dates / Time</option>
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
          className="enterprise-card p-4 border-[#BFDBFE] bg-[#FAFCFF] space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Ingest Monitoring Alert (Auto-Deduplicated &amp; Correlated)
            </h3>
            <button
              type="button"
              onClick={() => setShowNewAlertModal(false)}
              className="text-xs font-medium text-[#64748B] hover:text-[#142B4A]"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={newAlert.service_slug}
              onChange={(e) => setNewAlert({ ...newAlert, service_slug: e.target.value })}
              className="enterprise-input text-xs px-3 py-2"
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
              className="enterprise-input text-xs px-3 py-2"
            >
              <option value="P1">P1 – Critical</option>
              <option value="P2">P2 – High</option>
              <option value="P3">P3 – Medium</option>
              <option value="P4">P4 – Low</option>
            </select>
            <select
              value={newAlert.alert_type}
              onChange={(e) => setNewAlert({ ...newAlert, alert_type: e.target.value })}
              className="enterprise-input text-xs px-3 py-2"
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
              className="enterprise-input text-xs px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newAlert.title}
              onChange={(e) => setNewAlert({ ...newAlert, title: e.target.value })}
              placeholder="Alert title"
              className="enterprise-input text-xs px-3 py-2"
            />
            <input
              type="text"
              required
              value={newAlert.description}
              onChange={(e) => setNewAlert({ ...newAlert, description: e.target.value })}
              placeholder="Alert description"
              className="enterprise-input text-xs px-3 py-2"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busyAction}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors"
            >
              Submit Alert to Pipeline
            </button>
          </div>
        </form>
      )}

      {/* Split Workspace: Incidents List + Deep Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="enterprise-card p-4 xl:col-span-5 space-y-2.5 max-h-[590px] overflow-y-auto">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Correlated Incidents ({filteredIncidents.length})
            </h3>
            <Filter className="w-3.5 h-3.5 text-[#64748B]" />
          </div>

          {filteredIncidents.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#64748B]">
              No incidents match the selected filters.
            </div>
          ) : (
            filteredIncidents.map((inc) => {
              const active = selectedIncidentId === inc.id;
              return (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => onSelectIncident(inc.id)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                    active
                      ? "bg-[#EFF6FF] border-[#2563EB] shadow-xs"
                      : "bg-[#F8FAFC] border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#2563EB]">
                        {inc.code}
                      </span>
                      <SeverityBadge severity={inc.severity} />
                    </div>
                    <StatusBadge status={inc.status} />
                  </div>
                  <p className="text-xs font-semibold text-[#142B4A] mt-2">{inc.title}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-[#64748B]">
                    <span>
                      Affected: {(inc.affected_services || []).join(", ") || "—"}
                    </span>
                    <span className="font-mono font-medium">{inc.alert_count} alert(s)</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Incident Deep Inspector */}
        <div className="enterprise-card p-5 xl:col-span-7 space-y-4">
          {!selectedIncidentDetail ? (
            <div className="py-16 text-center text-sm text-[#64748B]">
              Select an incident on the left to inspect correlated alerts, affected services, and timeline.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-sm font-bold text-[#2563EB]">
                      {selectedIncidentDetail.code}
                    </span>
                    <SeverityBadge severity={selectedIncidentDetail.severity} />
                    <StatusBadge status={selectedIncidentDetail.status} />
                    {selectedIncidentDetail.lifecycle_stage && (
                      <span className="px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
                        {selectedIncidentDetail.lifecycle_stage}
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-[#142B4A] mt-1.5">
                    {selectedIncidentDetail.title}
                  </h3>
                  <p className="text-xs text-[#64748B] mt-1">
                    Primary candidate:{" "}
                    <span className="text-[#142B4A] font-semibold">
                      {selectedIncidentDetail.primary_service_name || "Pending RCA"}
                    </span>{" "}
                    · Affected:{" "}
                    {(selectedIncidentDetail.affected_services || []).join(", ")} · RCA:{" "}
                    <span className="font-mono text-[#172B4D]">
                      {selectedIncidentDetail.root_cause_status || "pending"}
                    </span>{" "}
                    · Remediation:{" "}
                    <span className="font-mono text-[#172B4D]">
                      {selectedIncidentDetail.remediation_status || "none"}
                    </span>{" "}
                    · Verification:{" "}
                    <span className="font-mono text-[#172B4D]">
                      {selectedIncidentDetail.verification_status || "pending"}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => onInvestigate(selectedIncidentDetail.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#142B4A] hover:bg-[#1E3A5F] text-white disabled:opacity-50 transition-colors"
                  >
                    <BrainCircuit className="w-3.5 h-3.5" />
                    Run AI Investigation
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateToRca(selectedIncidentDetail.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] border border-[#BFDBFE] transition-colors"
                  >
                    Open RCA Explorer
                  </button>
                  {selectedIncidentDetail.status !== "resolved" &&
                    selectedIncidentDetail.status !== "escalated" && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => onEscalate(selectedIncidentDetail.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#DC2626] border border-[#FECACA] transition-colors"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Escalate
                      </button>
                    )}
                </div>
              </div>

              {/* Correlated Alerts */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2">
                  Correlated Alerts ({(selectedIncidentDetail.alerts || []).length})
                </h4>
                <div className="space-y-2">
                  {(selectedIncidentDetail.alerts || []).map((al) => (
                    <div
                      key={al.id}
                      className="surface-subtle p-3 flex items-start justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <SeverityBadge severity={al.severity} />
                          <span className="text-xs font-semibold text-[#142B4A]">
                            {al.title}
                          </span>
                          {al.duplicate_count > 1 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
                              deduped x{al.duplicate_count}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#64748B] mt-1">{al.description}</p>
                        <div className="text-[11px] text-[#64748B] mt-1 font-mono">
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
                <h4 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2">
                  Lifecycle History
                </h4>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {(selectedIncidentDetail.timeline || []).map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-3 text-xs p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0]"
                    >
                      <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] font-mono text-[10px] font-semibold uppercase shrink-0">
                        {item.stage}
                      </span>
                      <span className="text-[#172B4D] flex-1">{item.message}</span>
                      <span className="text-[11px] text-[#64748B] font-mono shrink-0">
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

      {/* Live Alert Stream Table */}
      <div className="enterprise-card p-5">
        <div className="flex items-center gap-2 mb-3">
          <Bell className="w-4 h-4 text-[#2563EB]" />
          <h3 className="text-sm font-semibold text-[#142B4A]">
            Live Alert Stream &amp; Deduplication Ledger
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase text-[#64748B] bg-[#F8FAFC] border-y border-[#E2E8F0]">
              <tr>
                <th className="py-2.5 px-3">Severity</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3">Service</th>
                <th className="py-2.5 px-3">Title &amp; Description</th>
                <th className="py-2.5 px-3">Duplicates</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {(alerts || []).slice(0, 15).map((al) => (
                <tr key={al.id} className="hover:bg-[#F8FAFC] transition-colors">
                  <td className="py-2.5 px-3">
                    <SeverityBadge severity={al.severity} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#172B4D]">{al.source}</td>
                  <td className="py-2.5 px-3 font-medium text-[#142B4A]">{al.service_name}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-[#142B4A]">{al.title}</div>
                    <div className="text-[#64748B] text-[11px] line-clamp-1">
                      {al.description}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono font-semibold text-[#2563EB] tabular-nums">
                    x{al.duplicate_count}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={al.status} />
                      {onAcknowledgeAlert &&
                        al.status !== "resolved" &&
                        al.status !== "acknowledged" && (
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => onAcknowledgeAlert(al.id)}
                            className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] border border-[#BFDBFE]"
                          >
                            Ack
                          </button>
                        )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#64748B]">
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
