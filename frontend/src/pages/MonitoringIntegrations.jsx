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
import { StatusBadge, fmtMetric, formatUtcTime } from "../components/Badges";

export default function MonitoringIntegrations({
  integrationsData,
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

  return (
    <div className="space-y-5">
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Monitoring Integrations & Verified Service Registry
          </h2>
          <p className="text-xs text-slate-400">
            Live connectivity checks (green only when actively verified) and real-time endpoint probing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyAction}
            onClick={onTestWebhook}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            Test Alertmanager Webhook
          </button>
          <button
            type="button"
            disabled={busyAction}
            onClick={onProbeServices}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Probe All 7 Services
          </button>
          <button
            type="button"
            disabled={busyAction}
            onClick={onRefreshIntegrations}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#0E1320] hover:bg-[#151C2F] text-slate-200 border border-[#242E49]"
          >
            Re-Verify Connections
          </button>
        </div>
      </div>

      {/* Verified Integration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
        {cards.map(({ key, item, icon: Icon }) => {
          const isUp = Boolean(item.connected);
          return (
            <div
              key={key}
              className={`glass-panel p-4 space-y-2 ${
                isUp ? "border-emerald-500/30" : "border-rose-500/35"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon
                    className={`w-4 h-4 ${isUp ? "text-emerald-400" : "text-rose-400"}`}
                  />
                  <span className="text-xs font-semibold text-slate-100">
                    {item.name || key}
                  </span>
                </div>
                {isUp ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400" />
                )}
              </div>
              <StatusBadge status={item.status || (isUp ? "connected" : "disconnected")} />
              <p className="text-[11px] text-slate-300">{item.details || "Not checked"}</p>
              <div className="text-[10px] font-mono text-slate-500 flex justify-between">
                <span>{item.url || item.endpoint || item.engine || ""}</span>
                <span>{item.latency_ms ? `${item.latency_ms}ms` : ""}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Host vs Application vs Container Telemetry Scopes */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-panel p-4 space-y-2 text-xs">
          <h3 className="font-semibold text-blue-300">Host Machine Metrics (psutil)</h3>
          <div className="space-y-1 font-mono text-slate-300">
            <div>CPU: {fmtMetric(scopes.host_machine?.cpu_pct, "%")} ({scopes.host_machine?.cpu_cores ?? "N/A"} cores)</div>
            <div>
              Memory: {fmtMetric(scopes.host_machine?.memory_pct, "%")} (
              {fmtMetric(scopes.host_machine?.memory_available_mb, "MB")} /{" "}
              {fmtMetric(scopes.host_machine?.memory_total_mb, "MB")})
            </div>
            <div>
              Disk: {fmtMetric(scopes.host_machine?.disk_pct, "%")} (
              {fmtMetric(scopes.host_machine?.disk_available_gb, "GB")} free)
            </div>
            <div>
              Network: TX {fmtMetric(scopes.host_machine?.net_bytes_sent_mb, "MB")} / RX{" "}
              {fmtMetric(scopes.host_machine?.net_bytes_recv_mb, "MB")}
            </div>
          </div>
        </div>

        <div className="glass-panel p-4 space-y-2 text-xs">
          <h3 className="font-semibold text-violet-300">Application Process Metrics</h3>
          <div className="space-y-1 font-mono text-slate-300">
            <div>Source: {scopes.application_process?.source || "N/A"}</div>
            <div>PID: {scopes.application_process?.pid ?? "N/A"}</div>
            <div>Process CPU: {fmtMetric(scopes.application_process?.process_cpu_pct, "%")}</div>
            <div>Process RSS: {fmtMetric(scopes.application_process?.process_memory_mb, "MB")}</div>
            <div>
              API Avg Latency: {fmtMetric(scopes.application_process?.avg_response_time_ms, "ms")} · Error Rate:{" "}
              {fmtMetric(scopes.application_process?.error_rate_pct, "%")}
            </div>
          </div>
        </div>

        <div className="glass-panel p-4 space-y-2 text-xs">
          <h3 className="font-semibold text-cyan-300">Docker / Container Metrics</h3>
          <div className="font-mono text-slate-300">
            {scopes.docker_containers?.available ? (
              <div>{scopes.docker_containers.containers.length} containers active</div>
            ) : (
              <div className="text-slate-400">
                Status: N/A — {scopes.docker_containers?.reason || "cAdvisor/Docker socket unavailable"}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full Service Registry Table */}
      <div className="glass-panel p-5">
        <h3 className="text-sm font-semibold text-slate-100 mb-3">
          Live Service Registry ({(services || []).length} Monitored Services)
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-[11px] uppercase text-slate-400 border-b border-[#1E263D]">
              <tr>
                <th className="py-2 pr-3">Service ID</th>
                <th className="py-2 pr-3">Service Name</th>
                <th className="py-2 pr-3">Container</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Health Endpoint</th>
                <th className="py-2 pr-3">Monitoring</th>
                <th className="py-2 pr-3">State</th>
                <th className="py-2 pr-3">Resp Time</th>
                <th className="py-2 pr-3">Dependencies</th>
                <th className="py-2">Last Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#171F33]">
              {(services || []).map((svc) => (
                <tr key={svc.id} className="hover:bg-[#0D1220]">
                  <td className="py-2.5 pr-3 font-mono text-violet-300">{svc.slug}</td>
                  <td className="py-2.5 pr-3 font-medium text-slate-100">{svc.name}</td>
                  <td className="py-2.5 pr-3 font-mono text-slate-400">{svc.container_name}</td>
                  <td className="py-2.5 pr-3 text-slate-300">{svc.service_type}</td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-blue-300">
                    {svc.health_endpoint || "N/A"}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-300">{svc.monitoring_status}</td>
                  <td className="py-2.5 pr-3">
                    <StatusBadge status={svc.status} />
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-slate-200">
                    {fmtMetric(svc.response_time_ms, "ms")}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-400">
                    {(svc.dependencies || []).join(", ") || "—"}
                  </td>
                  <td className="py-2.5 font-mono text-slate-400">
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
        <div className="glass-panel p-5">
          <h3 className="text-sm font-semibold text-slate-100 mb-3">
            Prometheus Active Scrape Targets ({prom.targets.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
            {prom.targets.map((t, idx) => (
              <div
                key={idx}
                className="p-3 rounded-lg bg-[#090C15] border border-[#192136] flex items-center justify-between"
              >
                <div>
                  <div className="font-mono text-violet-300">{t.job}</div>
                  <div className="text-[11px] text-slate-400">{t.instance}</div>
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
