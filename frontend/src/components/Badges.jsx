import React from "react";

const SEVERITY_STYLES = {
  P1: "bg-rose-500/12 text-rose-300 border-rose-500/35 ring-1 ring-inset ring-rose-500/20",
  P2: "bg-amber-500/12 text-amber-300 border-amber-500/35 ring-1 ring-inset ring-amber-500/20",
  P3: "bg-sky-500/12 text-sky-300 border-sky-500/35 ring-1 ring-inset ring-sky-500/20",
  P4: "bg-slate-500/15 text-slate-300 border-slate-500/35",
};

const STATUS_STYLES = {
  healthy: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  degraded: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  critical: "bg-rose-500/12 text-rose-300 border-rose-500/35",
  unhealthy: "bg-rose-500/12 text-rose-300 border-rose-500/35",
  stopped: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  unknown: "bg-slate-700/30 text-slate-300 border-slate-600/50",
  offline: "bg-rose-500/15 text-rose-300 border-rose-500/40",
  connected: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  listening: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  disconnected: "bg-rose-500/12 text-rose-300 border-rose-500/35",
  open: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  investigating: "bg-violet-500/12 text-violet-300 border-violet-500/30",
  awaiting_approval: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  remediating: "bg-blue-500/12 text-blue-300 border-blue-500/30",
  verifying: "bg-cyan-500/12 text-cyan-300 border-cyan-500/30",
  resolved: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  escalated: "bg-fuchsia-500/12 text-fuchsia-300 border-fuchsia-500/30",
  firing: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  correlated: "bg-violet-500/12 text-violet-300 border-violet-500/30",
  acknowledged: "bg-sky-500/12 text-sky-300 border-sky-500/30",
  pending: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  approved: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  auto_approved: "bg-blue-500/12 text-blue-300 border-blue-500/30",
  rejected: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  succeeded: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  rolled_back: "bg-orange-500/12 text-orange-300 border-orange-500/30",
};

const RISK_STYLES = {
  low: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  medium: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  high: "bg-rose-500/12 text-rose-300 border-rose-500/35",
  critical: "bg-red-600/20 text-red-200 border-red-500/50",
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
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold tracking-wide rounded-md border ${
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
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider rounded-full border ${
        STATUS_STYLES[normalized] || "bg-slate-800/70 text-slate-300 border-slate-700"
      }`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-90" />
      {label}
    </span>
  );
}

export function RiskBadge({ risk }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider rounded-md border ${
        RISK_STYLES[risk] || RISK_STYLES.medium
      }`}
    >
      {risk} risk
    </span>
  );
}

export function KpiCard({
  title,
  value,
  subtext,
  icon: Icon,
  accent = "blue",
  progressPct = null,
}) {
  const accentMap = {
    blue: "bg-blue-500/10 text-blue-400 border-blue-500/25",
    purple: "bg-violet-500/10 text-violet-400 border-violet-500/25",
    emerald: "bg-emerald-500/10 text-emerald-400 border-emerald-500/25",
    amber: "bg-amber-500/10 text-amber-400 border-amber-500/25",
    rose: "bg-rose-500/10 text-rose-400 border-rose-500/25",
  };
  const barColorMap = {
    blue: "bg-blue-500",
    purple: "bg-violet-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
  };

  return (
    <div className="glass-panel p-4 flex flex-col justify-between transition-all duration-150 hover:border-slate-700/90 hover:bg-[#0E1422]">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {title}
        </span>
        {Icon && (
          <div className={`p-1.5 rounded-lg border ${accentMap[accent]}`}>
            <Icon className="w-3.5 h-3.5" />
          </div>
        )}
      </div>
      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-bold tracking-tight text-slate-50 tabular-nums">
          {value}
        </span>
        {subtext && (
          <span className="text-[11px] text-slate-400 font-medium truncate">
            {subtext}
          </span>
        )}
      </div>
      {progressPct !== null && progressPct !== undefined && !Number.isNaN(progressPct) && (
        <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColorMap[accent]}`}
            style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
          />
        </div>
      )}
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
