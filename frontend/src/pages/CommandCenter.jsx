import React, { useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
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
  failureModes,
  onPreviewImpact,
  onTriggerCustomSim,
  onTriggerScenario,
  onResetSimulation,
  onRecoverAll,
  onProbeServices,
  onOpenIncident,
  busyAction,
}) {
  const [selectedScenario, setSelectedScenario] = useState("memory_leak");
  const [simService, setSimService] = useState("postgres-primary");
  const [simMode, setSimMode] = useState("database_unavailability");
  const [impactPreview, setImpactPreview] = useState(null);
  const [autoPipeline, setAutoPipeline] = useState(true);

  if (!overview) {
    return (
      <div className="enterprise-card p-10 text-center text-sm text-[#64748B]">
        Loading live operational telemetry from IT Triage backend...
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

  const totalIncidents = (kpis.active_incidents || 0) + (kpis.resolved_incidents || 0);
  const serviceAvailabilityPct =
    kpis.total_services > 0
      ? Math.round((kpis.healthy_services / kpis.total_services) * 100)
      : 0;

  const handlePreviewImpact = async () => {
    if (!onPreviewImpact) return;
    const res = await onPreviewImpact(simService, simMode);
    setImpactPreview(res);
  };

  return (
    <div className="space-y-6">
      {/* Failure Impact Simulator & Scenario Lab */}
      <div className="enterprise-card p-4 space-y-4 border-l-4 border-l-[#2563EB]">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-2.5 rounded-xl bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#172554]">
                Failure Impact Simulator &amp; Autonomous Pipeline Lab
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Preview dependency propagation safely or trigger labeled simulated incidents without affecting real monitoring records
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Failure scenario selector"
              value={selectedScenario}
              onChange={(e) => setSelectedScenario(e.target.value)}
              className="enterprise-input text-xs px-3 py-2"
            >
              {(scenarios || []).map((s) => (
                <option key={s.key} value={s.key}>
                  [{s.severity}] {s.name}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#1E293B] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoPipeline}
                onChange={(e) => setAutoPipeline(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[#2563EB]"
              />
              Auto-triage &amp; contract
            </label>

            <button
              type="button"
              disabled={busyAction}
              onClick={() => onTriggerScenario(selectedScenario, autoPipeline)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs disabled:opacity-50 transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Run Scenario
            </button>

            {onResetSimulation && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => {
                  setImpactPreview(null);
                  onResetSimulation();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#F59E0B] border border-[#FDE68A] disabled:opacity-50 transition-colors"
              >
                Reset Simulation
              </button>
            )}

            <button
              type="button"
              disabled={busyAction}
              onClick={onRecoverAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#16A34A] border border-[#BBF7D0] disabled:opacity-50 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recover System
            </button>
          </div>
        </div>

        {/* Custom Service + Failure Mode Impact Previewer */}
        <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Service Impact Simulator:
            </span>
            <select
              aria-label="Select service to simulate"
              value={simService}
              onChange={(e) => setSimService(e.target.value)}
              className="enterprise-input text-xs px-2.5 py-1.5"
            >
              {(services || []).map((s) => (
                <option key={s.id} value={s.slug}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Select failure mode to simulate"
              value={simMode}
              onChange={(e) => setSimMode(e.target.value)}
              className="enterprise-input text-xs px-2.5 py-1.5"
            >
              {(failureModes || []).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label} ({m.severity})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busyAction}
              onClick={handlePreviewImpact}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white hover:bg-[#F8FAFC] text-[#172554] border border-[#CBD5E1]"
            >
              Preview Dependency Impact
            </button>
            {onTriggerCustomSim && (
              <button
                type="button"
                disabled={busyAction}
                onClick={() => onTriggerCustomSim(simService, simMode, autoPipeline)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#172554] hover:bg-[#1E3A5F] text-white disabled:opacity-50"
              >
                Simulate Failure
              </button>
            )}
          </div>
        </div>

        {impactPreview && (
          <div className="surface-subtle p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#FFFBEB] text-[#F59E0B] border border-[#FDE68A] font-mono text-[10px] font-bold">
                  ISOLATED SIMULATION PREVIEW
                </span>
                <span className="font-semibold text-[#172554]">
                  {impactPreview.selected_service?.name} — {impactPreview.failure_label}
                </span>
              </div>
              <span className="font-mono text-[#64748B]">
                Direct: {impactPreview.directly_affected_services?.length || 0} · Indirect:{" "}
                {impactPreview.indirectly_affected_services?.length || 0}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <div className="font-semibold text-[#172554] mb-1">Affected Services</div>
                <div className="text-[#64748B]">
                  Direct:{" "}
                  {(impactPreview.directly_affected_services || []).map((s) => s.name).join(", ") || "None"}
                </div>
                <div className="text-[#64748B] mt-0.5">
                  Indirect:{" "}
                  {(impactPreview.indirectly_affected_services || []).map((s) => s.name).join(", ") || "None"}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172554] mb-1">Business Impact</div>
                <div className="text-[#DC2626] font-medium">
                  {impactPreview.business_impact?.sla_risk || "Assessment unavailable"}
                </div>
                <div className="text-[#64748B] mt-0.5">
                  {impactPreview.business_impact?.customer_impact || ""}
                </div>
              </div>
              <div>
                <div className="font-semibold text-[#172554] mb-1">Expected API Failures & Alerts</div>
                <ul className="list-disc list-inside text-[#64748B] space-y-0.5">
                  {(impactPreview.expected_api_failures || []).slice(0, 2).map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                  {(impactPreview.expected_alerts || []).slice(0, 2).map((a, i) => (
                    <li key={`al-${i}`} className="text-[#F59E0B] font-mono">
                      [{a.severity}] {a.rule_name}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-semibold text-[#172554] mb-1">Recovery Recommendations</div>
                <ul className="list-disc list-inside text-[#0D9488] space-y-0.5">
                  {(impactPreview.recovery_recommendations || []).map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Primary Incident & Service Availability KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3.5">
        <KpiCard
          title="Total Incidents"
          value={totalIncidents}
          subtext={`${kpis.mttr_seconds}s MTTR`}
          icon={Activity}
          accent="navy"
        />
        <KpiCard
          title="Critical Incidents"
          value={kpis.critical_incidents}
          subtext="P1 severity"
          icon={AlertTriangle}
          accent={kpis.critical_incidents > 0 ? "rose" : "emerald"}
        />
        <KpiCard
          title="Open Incidents"
          value={kpis.active_incidents}
          subtext="active triage"
          icon={Flame}
          accent={kpis.active_incidents > 0 ? "amber" : "emerald"}
        />
        <KpiCard
          title="Resolved Incidents"
          value={kpis.resolved_incidents}
          subtext="verified"
          icon={ShieldCheck}
          accent="emerald"
        />
        <KpiCard
          title="Service Availability"
          value={`${serviceAvailabilityPct}%`}
          subtext={`${kpis.healthy_services}/${kpis.total_services} healthy`}
          icon={Server}
          accent={serviceAvailabilityPct === 100 ? "emerald" : "amber"}
          progressPct={serviceAvailabilityPct}
        />
        <KpiCard
          title="Active Alerts"
          value={kpis.alert_volume}
          subtext="deduped events"
          icon={Bell}
          accent="blue"
        />
        <KpiCard
          title="System Health"
          value={`${kpis.system_health_pct}%`}
          icon={HeartPulse}
          accent={kpis.system_health_pct >= 85 ? "teal" : "amber"}
          progressPct={kpis.system_health_pct}
        />
      </div>

      {/* Host & Application Telemetry Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <KpiCard
          title="CPU Utilization"
          value={fmtMetric(kpis.cpu_pct, "%")}
          subtext={host_metrics?.source || "psutil-host"}
          icon={Cpu}
          accent={(kpis.cpu_pct || 0) > 80 ? "rose" : "blue"}
          progressPct={kpis.cpu_pct}
        />
        <KpiCard
          title="Memory Utilization"
          value={fmtMetric(kpis.memory_pct, "%")}
          subtext={
            kpis.memory_available_mb !== undefined
              ? `${Math.round(kpis.memory_available_mb)}MB free`
              : undefined
          }
          icon={Database}
          accent={(kpis.memory_pct || 0) > 85 ? "amber" : "teal"}
          progressPct={kpis.memory_pct}
        />
        <KpiCard
          title="Disk Utilization"
          value={fmtMetric(kpis.disk_pct, "%")}
          subtext={
            kpis.disk_available_gb !== undefined ? `${kpis.disk_available_gb}GB free` : undefined
          }
          icon={HardDrive}
          accent={(kpis.disk_pct || 0) > 85 ? "rose" : "navy"}
          progressPct={kpis.disk_pct}
        />
        <KpiCard
          title="API Response Time"
          value={fmtMetric(kpis.api_response_time_ms, "ms")}
          subtext="probed avg"
          icon={Gauge}
          accent={(kpis.api_response_time_ms || 0) > 300 ? "amber" : "teal"}
        />
        <KpiCard
          title="Error Rate"
          value={fmtMetric(kpis.error_rate_pct, "%")}
          subtext="probed avg"
          icon={AlertTriangle}
          accent={(kpis.error_rate_pct || 0) > 2 ? "rose" : "emerald"}
        />
        <KpiCard
          title="Mean Time to Resolve"
          value={`${kpis.mttr_seconds}s`}
          subtext="average MTTR"
          icon={Clock}
          accent="blue"
        />
      </div>

      {/* Explicit Scope Attribution Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="enterprise-card p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#142B4A] flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-[#2563EB]" /> Host Machine ({host_metrics?.source || "psutil-host"})
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">
              {formatUtcTime(host_metrics?.timestamp)}
            </span>
          </div>
          <div className="font-mono text-[#172B4D] tabular-nums">
            RAM: {fmtMetric(host_metrics?.memory_available_mb, "MB")} avail /{" "}
            {fmtMetric(host_metrics?.memory_total_mb, "MB")} · Net TX/RX:{" "}
            {fmtMetric(host_metrics?.net_bytes_sent_mb, "MB")} /{" "}
            {fmtMetric(host_metrics?.net_bytes_recv_mb, "MB")}
          </div>
        </div>

        <div className="enterprise-card p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#142B4A] flex items-center gap-1.5">
              <Network className="w-3.5 h-3.5 text-[#0D9488]" /> Application Process ({application_metrics?.source})
            </span>
            <span className="font-mono text-[10px] text-[#64748B]">
              PID {application_metrics?.pid || "N/A"}
            </span>
          </div>
          <div className="font-mono text-[#172B4D] tabular-nums">
            Proc CPU: {fmtMetric(application_metrics?.process_cpu_pct, "%")} · RSS:{" "}
            {fmtMetric(application_metrics?.process_memory_mb, "MB")} · Requests:{" "}
            {application_metrics?.total_requests ?? 0}
          </div>
        </div>

        <div className="enterprise-card p-4 text-xs space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#142B4A]">
              Container Scope ({container_metrics?.source || "cadvisor"})
            </span>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#F1F5F9] text-[#64748B] border border-[#E2E8F0]">
              {container_metrics?.available ? "LIVE" : "N/A"}
            </span>
          </div>
          <div className="font-mono text-[#64748B]">
            {container_metrics?.available
              ? `${container_metrics.containers.length} container(s) tracked`
              : container_metrics?.reason || "N/A (Docker/cAdvisor unavailable)"}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <div className="enterprise-card p-5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-[#142B4A]">
                Real-Time Infrastructure &amp; Service Telemetry
              </h3>
              <p className="text-xs text-[#64748B]">
                Live samples from probed microservice /health and /metrics endpoints
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-medium text-[#64748B]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB]" /> CPU %
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0D9488]" /> Memory %
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Latency (ms)
              </span>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={metric_series}>
                <defs>
                  <linearGradient id="cpuLightGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="memLightGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0D9488" stopOpacity={0.18} />
                    <stop offset="95%" stopColor="#0D9488" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    color: "#172B4D",
                    boxShadow: "0 4px 14px rgba(20,43,74,0.08)",
                  }}
                />
                <Area type="monotone" dataKey="cpu_pct" name="CPU %" stroke="#2563EB" fill="url(#cpuLightGrad)" strokeWidth={2} />
                <Area type="monotone" dataKey="memory_pct" name="Memory %" stroke="#0D9488" fill="url(#memLightGrad)" strokeWidth={2} />
                <Area type="monotone" dataKey="latency_ms" name="Latency (ms)" stroke="#D97706" fillOpacity={0} strokeWidth={1.75} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="enterprise-card p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Severity Distribution &amp; Resolution Trend
            </h3>
            <p className="text-xs text-[#64748B]">P1–P4 counts &amp; opened vs resolved cadence</p>
          </div>
          <div className="h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severity_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="severity" stroke="#64748B" fontSize={11} />
                <YAxis allowDecimals={false} stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    color: "#172B4D",
                  }}
                />
                <Bar dataKey="count" name="Incidents" fill="#142B4A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="h-28 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={incident_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="period" stroke="#64748B" fontSize={10} />
                <YAxis allowDecimals={false} stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    color: "#172B4D",
                  }}
                />
                <Bar dataKey="opened" name="Opened" fill="#2563EB" radius={[3, 3, 0, 0]} />
                <Bar dataKey="resolved" name="Resolved" fill="#16A34A" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Operational Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Service Health Overview */}
        <div className="enterprise-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-[#142B4A]">
              Service Health Overview (7 Services)
            </h3>
            {onProbeServices && (
              <button
                type="button"
                disabled={busyAction}
                onClick={onProbeServices}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#2563EB] border border-[#BFDBFE] transition-colors"
              >
                Probe Now
              </button>
            )}
          </div>
          <div className="space-y-2">
            {services.map((svc) => (
              <div
                key={svc.id}
                className="surface-subtle p-3 flex items-center justify-between gap-2 hover:border-[#CBD5E1] transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-[#142B4A] truncate">
                      {svc.name}
                    </span>
                    <span className="text-[10px] font-mono text-[#64748B]">:{svc.port}</span>
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-1 flex flex-wrap items-center gap-2.5 font-mono tabular-nums">
                    <span>CPU {fmtMetric(svc.cpu_pct, "%")}</span>
                    <span>MEM {fmtMetric(svc.memory_pct, "%")}</span>
                    <span>Probe {fmtMetric(svc.response_time_ms, "ms")}</span>
                    <span>ERR {fmtMetric(svc.error_rate, "%")}</span>
                  </div>
                  <div className="text-[10px] text-[#64748B] font-mono mt-0.5">
                    {svc.metric_source || "pending"} · {formatUtcTime(svc.last_health_check)}
                  </div>
                </div>
                <StatusBadge status={svc.status} />
              </div>
            ))}
          </div>
        </div>

        {/* Recent Incident Activity */}
        <div className="enterprise-card p-5">
          <h3 className="text-sm font-semibold text-[#142B4A] mb-3">
            Recent Incident Activity
          </h3>
          <div className="space-y-2">
            {recent_incidents.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#64748B]">
                No incidents recorded yet.
              </div>
            ) : (
              recent_incidents.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => onOpenIncident(inc.id)}
                  className="w-full text-left surface-subtle p-3 hover:bg-[#EFF6FF]/60 hover:border-[#BFDBFE] transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-[#2563EB]">
                        {inc.code}
                      </span>
                      <SeverityBadge severity={inc.severity} />
                    </div>
                    <StatusBadge status={inc.status} />
                  </div>
                  <p className="text-xs text-[#172B4D] font-medium mt-1.5 line-clamp-1">
                    {inc.title}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-[#64748B] mt-1.5">
                    <span>{inc.primary_service_name || "Cluster"}</span>
                    <span className="font-mono tabular-nums">
                      {inc.mttr_seconds ? `MTTR ${inc.mttr_seconds}s` : formatUtcTime(inc.created_at)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Live Audit & Event Feed */}
        <div className="enterprise-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-[#142B4A]">Live Audit &amp; Event Feed</h3>
            <span className="inline-flex items-center gap-1.5 text-[11px] text-[#16A34A] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse" />
              Streaming
            </span>
          </div>
          <div className="space-y-2 max-h-[410px] overflow-y-auto pr-1">
            {live_events.map((ev) => (
              <div key={ev.id} className="surface-subtle p-2.5 text-xs">
                <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                  <span className="font-mono font-semibold text-[#0D9488]">{ev.event_type}</span>
                  <span className="font-mono">{formatUtcTime(ev.timestamp)}</span>
                </div>
                <p className="text-[#172B4D] mt-1 leading-snug">{ev.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
