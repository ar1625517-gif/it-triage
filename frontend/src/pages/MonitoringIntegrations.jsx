import React from "react";
import {
  Activity,
  CheckCircle2,
  Database,
  Radio,
  RefreshCw,
  Send,
  Server,
  Webhook,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { StatusBadge, fmtMetric, formatUtcTime } from "../components/Badges";

export default function MonitoringIntegrations({
  integrationsData,
  anomaliesData,
  services,
  onRefreshIntegrations,
  onProbeServices,
  onTestWebhook,
  busyAction,
}) {
  const integrations = integrationsData?.integrations || {};
  const scopes = integrationsData?.system_scopes || {};
  const prom = integrations.prometheus || {};
  const am = integrations.alertmanager || {};
  const db = integrations.database || {};
  const webhook = integrations.flask_webhook || {};
  const ws = integrations.websocket || {};

  const cards = [
    { key: "prometheus", item: prom, icon: Activity },
    { key: "alertmanager", item: am, icon: Radio },
    { key: "flask_webhook", item: webhook, icon: Webhook },
    { key: "database", item: db, icon: Database },
    { key: "websocket", item: ws, icon: Server },
  ];

  const serviceChartData = (services || []).map((s) => ({
    name: s.slug,
    cpu_pct: s.cpu_pct ?? 0,
    memory_pct: s.memory_pct ?? 0,
    latency_ms: s.response_time_ms ?? 0,
  }));

  return (
    <div className="space-y-5">
      <div className="enterprise-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#142B4A]">
            Monitoring Integrations &amp; Verified Service Registry
          </h2>
          <p className="text-xs text-[#64748B]">
            Live connectivity checks (verified before reporting connected) and real-time endpoint probing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction}
            onClick={onTestWebhook}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#142B4A] hover:bg-[#1E3A5F] text-white disabled:opacity-50 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            Test Alertmanager Webhook
          </button>
          <button
            type="button"
            disabled={busyAction}
            onClick={onProbeServices}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Probe All 7 Services
          </button>
          <button
            type="button"
            disabled={busyAction}
            onClick={onRefreshIntegrations}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-white hover:bg-[#F8FAFC] text-[#142B4A] border border-[#E2E8F0] transition-colors"
          >
            Re-Verify Connections
          </button>
        </div>
      </div>

      {/* Verified Integration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3.5">
        {cards.map(({ key, item, icon: Icon }) => {
          const isUp = Boolean(item.connected);
          return (
            <div
              key={key}
              className={`enterprise-card p-4 space-y-2 border-t-4 ${
                isUp ? "border-t-[#16A34A]" : "border-t-[#DC2626]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon
                    className={`w-4 h-4 ${isUp ? "text-[#16A34A]" : "text-[#DC2626]"}`}
                  />
                  <span className="text-xs font-semibold text-[#142B4A]">
                    {item.name || key}
                  </span>
                </div>
                {isUp ? (
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                ) : (
                  <XCircle className="w-4 h-4 text-[#DC2626]" />
                )}
              </div>
              <StatusBadge status={item.status || (isUp ? "connected" : "disconnected")} />
              <p className="text-[11px] text-[#64748B]">{item.details || "Not checked"}</p>
              <div className="text-[10px] font-mono text-[#64748B] flex justify-between">
                <span className="truncate">{item.url || item.endpoint || item.engine || ""}</span>
                <span>{item.latency_ms ? `${item.latency_ms}ms` : ""}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Resource Comparison Chart + Host/App/Container Scopes */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="enterprise-card p-5 xl:col-span-7">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#142B4A]">
                Service CPU, Memory &amp; Probe Latency Comparison
              </h3>
              <p className="text-xs text-[#64748B]">
                Live measurements collected from each registered service endpoint
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={serviceChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" stroke="#64748B" fontSize={10} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E2E8F0",
                    borderRadius: "10px",
                    fontSize: "12px",
                    color: "#172B4D",
                  }}
                />
                <Bar dataKey="cpu_pct" name="CPU %" fill="#2563EB" radius={[3, 3, 0, 0]} />
                <Bar dataKey="memory_pct" name="Memory %" fill="#0D9488" radius={[3, 3, 0, 0]} />
                <Bar dataKey="latency_ms" name="Probe ms" fill="#D97706" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 space-y-3">
          <div className="enterprise-card p-4 space-y-1.5 text-xs">
            <h3 className="font-semibold text-[#142B4A]">Host Machine Metrics (psutil)</h3>
            <div className="space-y-1 font-mono text-[#172B4D] tabular-nums">
              <div>
                CPU: {fmtMetric(scopes.host_machine?.cpu_pct, "%")} ({scopes.host_machine?.cpu_cores ?? "N/A"} cores)
              </div>
              <div>
                Memory: {fmtMetric(scopes.host_machine?.memory_pct, "%")} (
                {fmtMetric(scopes.host_machine?.memory_available_mb, "MB")} /{" "}
                {fmtMetric(scopes.host_machine?.memory_total_mb, "MB")})
              </div>
              <div>
                Disk: {fmtMetric(scopes.host_machine?.disk_pct, "%")} (
                {fmtMetric(scopes.host_machine?.disk_available_gb, "GB")} free) · Net:{" "}
                {fmtMetric(scopes.host_machine?.net_bytes_sent_mb, "MB")} TX /{" "}
                {fmtMetric(scopes.host_machine?.net_bytes_recv_mb, "MB")} RX
              </div>
            </div>
          </div>

          <div className="enterprise-card p-4 space-y-1.5 text-xs">
            <h3 className="font-semibold text-[#142B4A]">Application Process Metrics</h3>
            <div className="space-y-1 font-mono text-[#172B4D] tabular-nums">
              <div>
                Source: {scopes.application_process?.source || "N/A"} · PID:{" "}
                {scopes.application_process?.pid ?? "N/A"}
              </div>
              <div>
                Process CPU: {fmtMetric(scopes.application_process?.process_cpu_pct, "%")} · RSS:{" "}
                {fmtMetric(scopes.application_process?.process_memory_mb, "MB")}
              </div>
              <div>
                API Avg Latency: {fmtMetric(scopes.application_process?.avg_response_time_ms, "ms")} · Error Rate:{" "}
                {fmtMetric(scopes.application_process?.error_rate_pct, "%")}
              </div>
            </div>
          </div>

          <div className="enterprise-card p-4 space-y-1 text-xs">
            <h3 className="font-semibold text-[#142B4A]">Docker / Container Metrics</h3>
            <div className="font-mono text-[#64748B]">
              {scopes.docker_containers?.available ? (
                <div className="text-[#16A34A] font-semibold">
                  {scopes.docker_containers.containers.length} containers active
                </div>
              ) : (
                <div>
                  Status: N/A — {scopes.docker_containers?.reason || "cAdvisor/Docker socket unavailable"}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Statistical Anomaly & Threshold Detection */}
      <div className="enterprise-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#172554]">
              Statistical Anomaly &amp; Threshold Detection ({anomaliesData?.anomaly_count ?? 0} Active)
            </h3>
            <p className="text-xs text-[#64748B]">
              {anomaliesData?.note || "Compares current service telemetry against rolling historical mean & standard deviation."}
            </p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-[#F8FAFC] border border-[#E2E8F0] text-[#64748B]">
            Prometheus Live: {anomaliesData?.prometheus_live ? "YES" : "NO (Local Probe History)"}
          </span>
        </div>

        {(anomaliesData?.anomalies || []).length === 0 ? (
          <div className="surface-subtle p-4 text-xs text-[#16A34A] font-medium">
            All monitored metrics are within historical baseline (z-score &lt; 2.0) and static thresholds.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(anomaliesData?.anomalies || []).map((a, idx) => (
              <div key={idx} className="surface-subtle p-3.5 text-xs space-y-1.5 border-l-4 border-l-[#F59E0B]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#172554]">
                    {a.service_name} · {a.label}
                  </span>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] font-semibold bg-[#FFFBEB] text-[#F59E0B] border border-[#FDE68A]">
                    {a.detection_kind} ({a.anomaly_severity})
                  </span>
                </div>
                <div className="font-mono text-[#1E293B] tabular-nums">
                  Current: {a.current_value} · Baseline: {a.historical_baseline?.mean} ± {a.historical_baseline?.std_dev} · z={a.z_score} · Δ={a.rate_of_change_pct}%
                </div>
                <div className="text-[11px] text-[#0D9488] font-medium">
                  Next: {a.recommended_investigation}
                </div>
                <div className="text-[10px] font-mono text-[#64748B]">
                  Source: {a.monitoring_source} · {formatUtcTime(a.detection_timestamp)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Full Service Registry Table */}
      <div className="enterprise-card p-5">
        <h3 className="text-sm font-semibold text-[#142B4A] mb-3">
          Live Service Registry ({(services || []).length} Monitored Services)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase text-[#64748B] bg-[#F8FAFC] border-y border-[#E2E8F0]">
              <tr>
                <th className="py-2.5 px-3">Service ID</th>
                <th className="py-2.5 px-3">Service Name</th>
                <th className="py-2.5 px-3">Health</th>
                <th className="py-2.5 px-3">Monitoring</th>
                <th className="py-2.5 px-3">CPU</th>
                <th className="py-2.5 px-3">Memory</th>
                <th className="py-2.5 px-3">Latency</th>
                <th className="py-2.5 px-3">Error Rate</th>
                <th className="py-2.5 px-3">Endpoint</th>
                <th className="py-2.5 px-3">Last Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
              {(services || []).map((svc) => (
                <tr key={svc.id} className="hover:bg-[#F8FAFC] transition-colors">
                  <td className="py-2.5 px-3 font-mono font-semibold text-[#2563EB]">{svc.slug}</td>
                  <td className="py-2.5 px-3 font-semibold text-[#142B4A]">{svc.name}</td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={svc.status} />
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#64748B]">{svc.monitoring_status}</td>
                  <td className="py-2.5 px-3 font-mono text-[#172B4D]">{fmtMetric(svc.cpu_pct, "%")}</td>
                  <td className="py-2.5 px-3 font-mono text-[#172B4D]">{fmtMetric(svc.memory_pct, "%")}</td>
                  <td className="py-2.5 px-3 font-mono text-[#172B4D]">
                    {fmtMetric(svc.response_time_ms, "ms")}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#172B4D]">{fmtMetric(svc.error_rate, "%")}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[#2563EB]">
                    {svc.health_endpoint || "N/A"}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[#64748B]">
                    {formatUtcTime(svc.last_health_check)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Prometheus Scrape Targets (when connected) */}
      {(prom.targets || []).length > 0 && (
        <div className="enterprise-card p-5">
          <h3 className="text-sm font-semibold text-[#142B4A] mb-3">
            Prometheus Active Scrape Targets ({prom.targets.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            {prom.targets.map((t, idx) => (
              <div
                key={idx}
                className="surface-subtle p-3 flex items-center justify-between"
              >
                <div>
                  <div className="font-mono font-semibold text-[#2563EB]">{t.job}</div>
                  <div className="text-[11px] text-[#64748B]">{t.instance}</div>
                </div>
                <StatusBadge status={t.health === "up" ? "healthy" : "unhealthy"} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
