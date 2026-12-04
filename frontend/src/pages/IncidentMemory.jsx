import React, { useState } from "react";
import { Award, History, Search, Sparkles } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatusBadge, formatUtcTime } from "../components/Badges";

export default function IncidentMemory({
  memories,
  analytics,
  runbooks,
  auditEvents,
  onSearchMemory,
}) {
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState(null);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await onSearchMemory(query);
    setSearchResults(res.results || []);
  };

  const displayed = searchResults !== null ? searchResults : memories || [];

  const runbookChartData = (runbooks || []).map((r) => ({
    id: r.runbook_id,
    success_rate: r.success_rate,
    runs: r.success_count + r.failure_count,
  }));

  return (
    <div className="space-y-5">
      {/* RAG Semantic Search Header */}
      <div className="enterprise-card p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#142B4A]">
            Historical Incident Memory &amp; Continuous Learning (RAG)
          </h2>
          <p className="text-xs text-[#64748B]">
            Searchable historical incident knowledge base with root causes, resolution steps, and success rates
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by incident ID or keyword..."
              className="enterprise-input w-72 text-xs pl-8 pr-3 py-2"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white transition-colors"
          >
            Search Memory
          </button>
          {searchResults !== null && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSearchResults(null);
              }}
              className="px-2.5 py-2 rounded-lg text-xs font-medium text-[#64748B] hover:text-[#142B4A]"
            >
              Clear
            </button>
          )}
        </form>
      </div>

      {/* Operational Reliability Analytics (Real Stored Records) */}
      {analytics && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="enterprise-card p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#64748B]">MTTD</div>
              <div className="text-xl font-bold text-[#172554] mt-1 tabular-nums">{analytics.mttd_seconds}s</div>
              <div className="text-[11px] text-[#64748B]">Mean Time to Detect</div>
            </div>
            <div className="enterprise-card p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#64748B]">MTTR</div>
              <div className="text-xl font-bold text-[#172554] mt-1 tabular-nums">{analytics.mttr_seconds}s</div>
              <div className="text-[11px] text-[#64748B]">Mean Time to Resolve</div>
            </div>
            <div className="enterprise-card p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#64748B]">Total Incidents</div>
              <div className="text-xl font-bold text-[#172554] mt-1 tabular-nums">{analytics.total_incidents}</div>
              <div className="text-[11px] text-[#64748B]">
                {analytics.real_incident_count} live · {analytics.simulated_incident_count} sim
              </div>
            </div>
            <div className="enterprise-card p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#64748B]">Remediation Success</div>
              <div className="text-xl font-bold text-[#16A34A] mt-1 tabular-nums">
                {analytics.successful_remediation_rate_pct}%
              </div>
              <div className="text-[11px] text-[#64748B]">
                Failed: {analytics.failed_remediation_rate_pct}%
              </div>
            </div>
            <div className="enterprise-card p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#64748B]">Service Availability</div>
              <div className="text-xl font-bold text-[#0D9488] mt-1 tabular-nums">
                {analytics.service_availability_pct}%
              </div>
              <div className="text-[11px] text-[#64748B]">Current fleet health</div>
            </div>
            <div className="enterprise-card p-3.5">
              <div className="text-[10px] font-semibold uppercase text-[#64748B]">Top Affected</div>
              <div className="text-sm font-bold text-[#2563EB] mt-1.5 truncate">
                {analytics.most_affected_services?.[0]?.service || "—"}
              </div>
              <div className="text-[11px] text-[#64748B]">
                {analytics.most_affected_services?.[0]?.incident_count || 0} incident(s)
              </div>
            </div>
          </div>
          <div className="text-[11px] text-[#64748B] px-1">
            {analytics.data_transparency_note}
          </div>
        </div>
      )}

      {/* Memories + Runbook Effectiveness Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="enterprise-card p-5 xl:col-span-7 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#2563EB]" />
            <h3 className="text-sm font-semibold text-[#142B4A]">
              {searchResults !== null
                ? `Semantic RAG Matches (${displayed.length})`
                : `Learned Incident Knowledge Base (${displayed.length})`}
            </h3>
          </div>

          <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
            {displayed.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#64748B]">
                No matching historical incidents found.
              </div>
            ) : (
              displayed.map((mem) => (
                <div
                  key={mem.id}
                  className="surface-subtle p-4 space-y-2 hover:border-[#CBD5E1] transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#142B4A]">
                        {mem.incident_code}
                      </span>
                      <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
                        {mem.resolution_runbook_id}
                      </span>
                      {mem.similarity_score !== undefined && (
                        <span className="font-mono text-[11px] font-semibold text-[#16A34A]">
                          {Math.round(mem.similarity_score * 100)}% match
                        </span>
                      )}
                    </div>
                    <StatusBadge
                      status={mem.outcome === "success" ? "succeeded" : "rolled_back"}
                    />
                  </div>
                  <div className="text-sm font-semibold text-[#142B4A]">{mem.title}</div>
                  <div className="text-xs text-[#172B4D]">
                    <span className="font-semibold text-[#64748B]">Root Cause:</span> {mem.root_cause}
                  </div>
                  <div className="text-xs text-[#14532D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-2.5 space-y-1">
                    <div>
                      <span className="font-semibold">Resolution Steps / Lesson:</span>{" "}
                      {mem.lessons_learned}
                    </div>
                    {mem.remediation_actions?.length > 0 && (
                      <div className="text-[11px] text-[#172B4D]">
                        <span className="font-semibold">Actions Executed:</span>{" "}
                        {mem.remediation_actions.join(" → ")}
                      </div>
                    )}
                    {mem.approval_details?.contract_code && (
                      <div className="text-[11px] font-mono text-[#0D9488]">
                        Contract: {mem.approval_details.contract_code} · Approved by{" "}
                        {mem.approval_details.approved_by || "auto-policy"} ({mem.approval_details.approval_status})
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#64748B] font-mono">
                    <span>Related Service: {mem.service_slug}</span>
                    <span className="font-semibold text-[#0D9488]">
                      Resolution Effectiveness: {Math.round(mem.effectiveness_score * 100)}%
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="enterprise-card p-5 xl:col-span-5 space-y-4">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#0D9488]" />
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Runbook Resolution Success Rate
            </h3>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={runbookChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="id" stroke="#64748B" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    color: "#172B4D",
                  }}
                />
                <Bar
                  dataKey="success_rate"
                  name="Success Rate %"
                  fill="#0D9488"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0]">
            <div className="flex items-center gap-2 mb-2">
              <History className="w-4 h-4 text-[#142B4A]" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                Immutable Audit Trail
              </h4>
            </div>
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {(auditEvents || []).slice(0, 20).map((ev) => (
                <div
                  key={ev.id}
                  className="surface-subtle p-2 text-[11px]"
                >
                  <div className="flex items-center justify-between text-[#64748B] font-mono">
                    <span className="font-semibold text-[#2563EB]">{ev.event_type}</span>
                    <span>{formatUtcTime(ev.timestamp)}</span>
                  </div>
                  <div className="text-[#172B4D] mt-0.5">{ev.summary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
