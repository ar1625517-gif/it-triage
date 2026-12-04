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
      <div className="glass-panel p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Historical Incident Memory & Continuous Learning (RAG)
          </h2>
          <p className="text-xs text-slate-400">
            Semantic vector retrieval over past incidents, effectiveness scores, and immutable audit ledger
          </p>
        </div>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Semantic search (e.g. database pool lock)"
              className="w-72 bg-[#090D16] border border-[#242E49] text-xs rounded-lg pl-8 pr-3 py-2 text-slate-200 focus:outline-none focus:border-violet-500"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white"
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
              className="px-2.5 py-2 rounded-lg text-xs text-slate-400 hover:text-slate-200"
            >
              Clear
            </button>
          )}
        </form>
      </div>

      {/* Memories + Runbook Effectiveness Chart */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="glass-panel p-5 xl:col-span-7 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {searchResults !== null
                ? `Semantic RAG Matches (${displayed.length})`
                : `Learned Incident Knowledge Base (${displayed.length})`}
            </h3>
          </div>

          <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
            {displayed.map((mem) => (
              <div
                key={mem.id}
                className="p-4 rounded-xl bg-[#090C15] border border-[#1A2237] space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-violet-300">
                      {mem.incident_code}
                    </span>
                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-blue-500/15 text-blue-300">
                      {mem.resolution_runbook_id}
                    </span>
                    {mem.similarity_score !== undefined && (
                      <span className="font-mono text-[11px] text-emerald-400">
                        {Math.round(mem.similarity_score * 100)}% match
                      </span>
                    )}
                  </div>
                  <StatusBadge
                    status={mem.outcome === "success" ? "succeeded" : "rolled_back"}
                  />
                </div>
                <div className="text-sm font-semibold text-slate-100">{mem.title}</div>
                <div className="text-xs text-slate-300">
                  <span className="text-slate-400">Root Cause:</span> {mem.root_cause}
                </div>
                <div className="text-xs text-emerald-300/90 bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-2.5">
                  <span className="font-semibold">Lesson Learned:</span>{" "}
                  {mem.lessons_learned}
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono">
                  <span>Service: {mem.service_slug}</span>
                  <span>Effectiveness: {Math.round(mem.effectiveness_score * 100)}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="glass-panel p-5 xl:col-span-5 space-y-4">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Runbook Effectiveness Learning Metrics
            </h3>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={runbookChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E263D" />
                <XAxis dataKey="id" stroke="#64748B" fontSize={11} />
                <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B0F1A",
                    borderColor: "#1E263D",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="success_rate"
                  name="Success Rate %"
                  fill="#3B82F6"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="pt-2 border-t border-[#1E263D]">
            <div className="flex items-center gap-2 mb-2">
              <History className="w-4 h-4 text-violet-400" />
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Immutable Audit Trail
              </h4>
            </div>
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {(auditEvents || []).slice(0, 20).map((ev) => (
                <div
                  key={ev.id}
                  className="p-2 rounded bg-[#090C15] border border-[#171F33] text-[11px]"
                >
                  <div className="flex items-center justify-between text-slate-400 font-mono">
                    <span className="text-violet-300">{ev.event_type}</span>
                    <span>{formatUtcTime(ev.timestamp)}</span>
                  </div>
                  <div className="text-slate-200 mt-0.5">{ev.summary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
