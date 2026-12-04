import React, { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  Flame,
  Gauge,
  HardDrive,
  HeartPulse,
  Network,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  KpiCard,
  SeverityBadge,
  StatusBadge,
  fmtMetric,
  formatUtcTime,
} from "../components/Badges";

export default function CommandCenter({
  overview,
  scenarios,
  onTriggerScenario,
  onRecoverAll,
  onProbeServices,
  onOpenIncident,
  busyAction,
}) {
  const [selectedScenario, setSelectedScenario] = useState("memory_leak");
  const [autoPipeline, setAutoPipeline] = useState(true);

  if (!overview) {
    return (
      <div className="glass-panel p-10 text-center text-sm text-slate-400">
        Connecting to IT Triage telemetry stream...
      </div>
    );
  }

  const {
    kpis,
    host_metrics,
    application_metrics,
    container_metrics,
    metric_series,
    severity_distribution,
    incident_trend,
    services,
    recent_incidents,
    live_events,
  } = overview;

  return (
    <div className="space-y-6">
      {/* Executive Simulation & Recovery Control Strip */}
      <div className="glass-panel p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-violet-500/25 bg-gradient-to-r from-[#0B101D] via-[#0D1324] to-[#0B101D]">
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 rounded-xl bg-violet-500/15 text-violet-300 border border-violet-500/30">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white tracking-tight">
              Failure Injection &amp; Autonomous Pipeline Lab
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Inject cascading faults into live services and watch correlation, RCA, and remediation execute
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Failure scenario selector"
            value={selectedScenario}
            onChange={(e) => setSelectedScenario(e.target.value)}
            className="bg-[#060911] border border-slate-700/80 text-slate-200 text-xs rounded-lg px-3 py-2 focus:outline-none focus:border-violet-500"
          >
            {(scenarios || []).map((s) => (
              <option key={s.key} value={s.key}>
                [{s.severity}] {s.name}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#060911] border border-slate-800 text-xs text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoPipeline}
              onChange={(e) => setAutoPipeline(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-violet-500"
            />
            Auto-triage &amp; contract
          </label>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => onTriggerScenario(selectedScenario, autoPipeline)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white shadow-md shadow-violet-600/20 disabled:opacity-50 transition-all"
          >
            <Play className="w-3.5 h-3.5" />
            Inject Scenario
          </button>

          <button
            type="button"
            disabled={busyAction}
            onClick={onRecoverAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 disabled:opacity-50 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reset Healthy
          </button>
        </div>
      </div>

      {/* Primary Operational KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <KpiCard
          title="System Health"
          value={`${kpis.system_health_pct}%`}
          icon={HeartPulse}
          accent={kpis.system_health_pct >= 85 ? "emerald" : "amber"}
          progressPct={kpis.system_health_pct}
        />
        <KpiCard
          title="Monitored Services"
          value={kpis.total_services}
          subtext="registered"
          icon={Server}
          accent="blue"
        />
        <KpiCard
          title="Healthy Services"
          value={kpis.healthy_services}
          subtext={`${kpis.unhealthy_services} impacted`}
          icon={CheckCircle2}
          accent="emerald"
        />
        <KpiCard
          title="Unhealthy Services"
          value={kpis.unhealthy_services}
          icon={AlertTriangle}
          accent={kpis.unhealthy_services > 0 ? "rose" : "emerald"}
        />
        <KpiCard
          title="Active Incidents"
          value={kpis.active_incidents}
          subtext={`${kpis.critical_incidents} P1`}
          icon={Flame}
          accent={kpis.active_incidents > 0 ? "amber" : "emerald"}
        />
        <KpiCard
          title="Resolved Incidents"
          value={kpis.resolved_incidents}
          icon={ShieldCheck}
          accent="purple"
        />
        <KpiCard
          title="Mean Time to Resolve"
          value={`${kpis.mttr_seconds}s`}
          subtext={`${kpis.alert_volume} alerts`}
          icon={Clock}
          accent="blue"
        />
      </div>

      {/* Host & Application Telemetry Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-3">
        <KpiCard
          title="Host CPU (psutil)"
          value={fmtMetric(kpis.cpu_pct, "%")}
          subtext={host_metrics?.source || "psutil"}
          icon={Cpu}
          accent={(kpis.cpu_pct || 0) > 80 ? "rose" : "blue"}
          progressPct={kpis.cpu_pct}
        />
        <KpiCard
          title="Host Memory (psutil)"
          value={fmtMetric(kpis.memory_pct, "%")}
          subtext={
            kpis.memory_available_mb !== undefined
              ? `${Math.round(kpis.memory_available_mb)}MB free`
              : undefined
          }
          icon={Database}
          accent={(kpis.memory_pct || 0) > 85 ? "amber" : "purple"}
          progressPct={kpis.memory_pct}
        />
        <KpiCard
          title="Host Disk (psutil)"
          value={fmtMetric(kpis.disk_pct, "%")}
          subtext={
            kpis.disk_available_gb !== undefined ? `${kpis.disk_available_gb}GB free` : undefined
          }
          icon={HardDrive}
          accent={(kpis.disk_pct || 0) > 85 ? "rose" : "blue"}
          progressPct={kpis.disk_pct}
        />
        <KpiCard
          title="API Response Time"
          value={fmtMetric(kpis.api_response_time_ms, "ms")}
          subtext="probed avg"
          icon={Gauge}
          accent={(kpis.api_response_time_ms || 0) > 300 ? "amber" : "emerald"}
        />
        <KpiCard
          title="App Error Rate"
          value={fmtMetric(kpis.error_rate_pct, "%")}
          subtext="probed avg"
          icon={AlertTriangle}
          accent={(kpis.error_rate_pct || 0) > 2 ? "rose" : "emerald"}
        />
        <KpiCard
          title="Alert Volume"
          value={kpis.alert_volume}
          subtext="deduped events"
          icon={Activity}
          accent="purple"
        />
      </div>

      {/* Telemetry Scope Attribution Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="glass-panel p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="font-semibold text-blue-300 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5" /> Host Machine ({host_metrics?.source || "psutil-host"})
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              {formatUtcTime(host_metrics?.timestamp)}
            </span>
          </div>
          <div className="font-mono text-slate-200 tabular-nums">
            RAM: {fmtMetric(host_metrics?.memory_available_mb, "MB")} avail /{" "}
            {fmtMetric(host_metrics?.memory_total_mb, "MB")} · Net TX/RX:{" "}
            {fmtMetric(host_metrics?.net_bytes_sent_mb, "MB")} /{" "}
            {fmtMetric(host_metrics?.net_bytes_recv_mb, "MB")}
          </div>
        </div>

        <div className="glass-panel p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="font-semibold text-violet-300 flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5" /> Backend Process ({application_metrics?.source})
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              PID {application_metrics?.pid || "N/A"}
            </span>
          </div>
          <div className="font-mono text-slate-200 tabular-nums">
            Proc CPU: {fmtMetric(application_metrics?.process_cpu_pct, "%")} · RSS:{" "}
            {fmtMetric(application_metrics?.process_memory_mb, "MB")} · Requests:{" "}
            {application_metrics?.total_requests ?? 0}
          </div>
        </div>

        <div className="glass-panel p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between text-slate-400">
            <span className="font-semibold text-cyan-300">
              Container Scope ({container_metrics?.source || "cadvisor"})
            </span>
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
              {container_metrics?.available ? "LIVE" : "N/A"}
            </span>
          </div>
          <div className="font-mono text-slate-400">
            {container_metrics?.available
              ? `${container_metrics.containers.length} container(s) tracked`
              : container_metrics?.reason || "N/A (Docker/cAdvisor unavailable)"}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="glass-panel p-5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Real-Time Fleet Telemetry
              </h3>
              <p className="text-xs text-slate-400">
                Measured samples from live service /health &amp; /metrics probes
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-violet-500" /> CPU %
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500" /> Memory %
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-cyan-400" /> Latency (ms)
              </span>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metric_series}>
                <defs>
                  <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="memGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#161E31" />
                <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#080C16",
                    borderColor: "#1E293B",
                    borderRadius: "10px",
                    fontSize: "12px",
                  }}
                />
                <Area type="monotone" dataKey="cpu_pct" name="CPU %" stroke="#8B5CF6" fill="url(#cpuGrad)" strokeWidth={2} />
                <Area type="monotone" dataKey="memory_pct" name="Memory %" stroke="#3B82F6" fill="url(#memGrad)" strokeWidth={2} />
                <Area type="monotone" dataKey="latency_ms" name="Latency (ms)" stroke="#22D3EE" fillOpacity={0} strokeWidth={1.5} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="glass-panel p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Severity Distribution &amp; Trend
            </h3>
            <p className="text-xs text-slate-400">P1–P4 distribution &amp; resolution cadence</p>
          </div>
          <div className="h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severity_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#161E31" />
                <XAxis dataKey="severity" stroke="#64748B" fontSize={11} />
                <YAxis allowDecimals={false} stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#080C16",
                    borderColor: "#1E293B",
                    borderRadius: "10px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="count" name="Incidents" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={incident_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#161E31" />
                <XAxis dataKey="period" stroke="#64748B" fontSize={10} />
                <YAxis allowDecimals={false} stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#080C16",
                    borderColor: "#1E293B",
                    borderRadius: "10px",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="opened" name="Opened" fill="#3B82F6" radius={[3, 3, 0, 0]} />
                <Bar dataKey="resolved" name="Resolved" fill="#10B981" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Operational Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="glass-panel p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Verified Service Health (7 Services)
            </h3>
            {onProbeServices && (
              <button
                type="button"
                disabled={busyAction}
                onClick={onProbeServices}
                className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-blue-500/12 hover:bg-blue-500/20 text-blue-300 border border-blue-500/30 transition-colors"
              >
                Probe Now
              </button>
            )}
          </div>
          <div className="space-y-2">
            {services.map((svc) => (
              <div
                key={svc.id}
                className="surface-inset p-3 flex items-center justify-between gap-2 hover:border-slate-700 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-100 truncate">
                      {svc.name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500">:{svc.port}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex flex-wrap items-center gap-2.5 font-mono tabular-nums">
                    <span>CPU {fmtMetric(svc.cpu_pct, "%")}</span>
                    <span>MEM {fmtMetric(svc.memory_pct, "%")}</span>
                    <span>Probe {fmtMetric(svc.response_time_ms, "ms")}</span>
                    <span>ERR {fmtMetric(svc.error_rate, "%")}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                    {svc.metric_source || "pending"} · {formatUtcTime(svc.last_health_check)}
                  </div>
                </div>
                <StatusBadge status={svc.status} />
              </div>
            ))}
          </div>
        </div>

        <div className="glass-panel p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-3">
            Recent Incident Timeline
          </h3>
          <div className="space-y-2">
            {recent_incidents.map((inc) => (
              <button
                key={inc.id}
                type="button"
                onClick={() => onOpenIncident(inc.id)}
                className="w-full text-left surface-inset p-3 hover:bg-slate-900/90 hover:border-violet-500/40 transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-violet-300">
                      {inc.code}
                    </span>
                    <SeverityBadge severity={inc.severity} />
                  </div>
                  <StatusBadge status={inc.status} />
                </div>
                <p className="text-xs text-slate-200 font-medium mt-1.5 line-clamp-1">
                  {inc.title}
                </p>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
                  <span>{inc.primary_service_name || "Cluster"}</span>
                  <span className="font-mono tabular-nums">
                    {inc.mttr_seconds ? `MTTR ${inc.mttr_seconds}s` : formatUtcTime(inc.created_at)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="glass-panel p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-100">Live Audit &amp; Event Feed</h3>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Streaming
            </span>
          </div>
          <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
            {live_events.map((ev) => (
              <div key={ev.id} className="surface-inset p-2.5 text-xs">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-mono text-blue-400">{ev.event_type}</span>
                  <span className="font-mono">{formatUtcTime(ev.timestamp)}</span>
                </div>
                <p className="text-slate-200 mt-1 leading-snug">{ev.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
