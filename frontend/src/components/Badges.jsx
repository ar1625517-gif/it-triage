import React from "react";

const SEVERITY_STYLES = {
  P1: "bg-rose-500/15 text-rose-400 border-rose-500/40",
  P2: "bg-amber-500/15 text-amber-400 border-amber-500/40",
  P3: "bg-sky-500/15 text-sky-400 border-sky-500/40",
  P4: "bg-slate-500/15 text-slate-300 border-slate-500/40",
};

const STATUS_STYLES = {
  healthy: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  degraded: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  critical: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  unhealthy: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  stopped: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  unknown: "bg-slate-600/20 text-slate-300 border-slate-500/40",
  offline: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  connected: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  listening: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  disconnected: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  open: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  investigating: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  awaiting_approval: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  remediating: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  verifying: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  resolved: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  escalated: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30",
  firing: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  correlated: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  acknowledged: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  pending: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  approved: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  auto_approved: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  rejected: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  succeeded: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  rolled_back: "bg-orange-500/15 text-orange-300 border-orange-500/30",
};

const RISK_STYLES = {
  low: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  medium: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  high: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  critical: "bg-red-600/20 text-red-300 border-red-500/50",
};

export function fmtMetric(value, suffix = "") {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "N/A";
  }
  return `${value}${suffix}`;
}

export function SeverityBadge({ severity }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-md border ${
        SEVERITY_STYLES[severity] || SEVERITY_STYLES.P3
      }`}
    >
      {severity}
    </span>
  );
}

export function StatusBadge({ status }) {
  const normalized = String(status || "unknown").toLowerCase();
  const label = normalized.replaceAll("_", " ").toUpperCase();
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${
        STATUS_STYLES[normalized] || "bg-slate-700/40 text-slate-300 border-slate-600"
      }`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

export function RiskBadge({ risk }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-semibold uppercase tracking-wide rounded border ${
        RISK_STYLES[risk] || RISK_STYLES.medium
      }`}
    >
      {risk} risk
    </span>
  );
}

export function KpiCard({ title, value, subtext, icon: Icon, accent = "blue" }) {
  const accentMap = {
    blue: "from-blue-500/20 to-blue-600/5 text-blue-400 border-blue-500/25",
    purple: "from-violet-500/20 to-violet-600/5 text-violet-400 border-violet-500/25",
    emerald: "from-emerald-500/20 to-emerald-600/5 text-emerald-400 border-emerald-500/25",
    amber: "from-amber-500/20 to-amber-600/5 text-amber-400 border-amber-500/25",
    rose: "from-rose-500/20 to-rose-600/5 text-rose-400 border-rose-500/25",
  };
  return (
    <div className="glass-panel p-4 flex flex-col justify-between transition-colors hover:border-slate-700">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
          {title}
        </span>
        {Icon && (
          <div className={`p-2 rounded-lg bg-gradient-to-br border ${accentMap[accent]}`}>
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <span className="text-2xl font-bold tracking-tight text-slate-50">{value}</span>
        {subtext && <span className="text-xs text-slate-400">{subtext}</span>}
      </div>
    </div>
  );
}

export function formatUtcTime(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return iso;
  }
}
