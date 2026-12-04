import React from "react";

const SEVERITY_STYLES = {
  P1: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  P2: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  P3: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  P4: "bg-[#F1F5F9] text-[#64748B] border-[#CBD5E1]",
};

const STATUS_STYLES = {
  healthy: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  degraded: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  critical: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  unhealthy: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  stopped: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  unknown: "bg-[#F1F5F9] text-[#64748B] border-[#CBD5E1]",
  offline: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  connected: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  listening: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  disconnected: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  open: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  investigating: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  awaiting_approval: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  remediating: "bg-[#F0FDFA] text-[#0D9488] border-[#99F6E4]",
  verifying: "bg-[#F0FDFA] text-[#0D9488] border-[#99F6E4]",
  resolved: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  escalated: "bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]",
  firing: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  correlated: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  acknowledged: "bg-[#F0FDFA] text-[#0D9488] border-[#99F6E4]",
  pending: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  approved: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  auto_approved: "bg-[#EFF6FF] text-[#2563EB] border-[#BFDBFE]",
  rejected: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  succeeded: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  rolled_back: "bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]",
};

const RISK_STYLES = {
  low: "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]",
  medium: "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]",
  high: "bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]",
  critical: "bg-[#FEF2F2] text-[#DC2626] border-[#FCA5A5]",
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
        SEVERITY_STYLES[severity] || SEVERITY_STYLES.P4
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
        STATUS_STYLES[normalized] || "bg-[#F1F5F9] text-[#64748B] border-[#CBD5E1]"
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
    blue: "bg-[#EFF6FF] text-[#2563EB] border-[#DBEAFE]",
    navy: "bg-[#EEF2F7] text-[#142B4A] border-[#CBD5E1]",
    teal: "bg-[#F0FDFA] text-[#0D9488] border-[#CCFBF1]",
    emerald: "bg-[#F0FDF4] text-[#16A34A] border-[#DCFCE7]",
    amber: "bg-[#FFFBEB] text-[#D97706] border-[#FEF3C7]",
    rose: "bg-[#FEF2F2] text-[#DC2626] border-[#FEE2E2]",
  };
  const barColorMap = {
    blue: "bg-[#2563EB]",
    navy: "bg-[#142B4A]",
    teal: "bg-[#0D9488]",
    emerald: "bg-[#16A34A]",
    amber: "bg-[#D97706]",
    rose: "bg-[#DC2626]",
  };

  const resolvedAccent = accentMap[accent] ? accent : "blue";

  return (
    <div className="enterprise-card p-4 flex flex-col justify-between transition-all duration-150 hover:shadow-[0_4px_12px_rgba(20,43,74,0.08)] hover:border-[#CBD5E1]">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
          {title}
        </span>
        {Icon && (
          <div className={`p-1.5 rounded-lg border ${accentMap[resolvedAccent]}`}>
            <Icon className="w-3.5 h-3.5" />
          </div>
        )}
      </div>
      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <span className="text-2xl font-bold tracking-tight text-[#142B4A] tabular-nums">
          {value}
        </span>
        {subtext && (
          <span className="text-[11px] text-[#64748B] font-medium truncate">
            {subtext}
          </span>
        )}
      </div>
      {progressPct !== null && progressPct !== undefined && !Number.isNaN(progressPct) && (
        <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColorMap[resolvedAccent]}`}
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
