import React from "react";
import { AlertTriangle, BellRing, CheckCircle2, ExternalLink, X } from "lucide-react";
import { SeverityBadge } from "./Badges";

const STYLE_BY_PRIORITY = {
  critical: {
    border: "border-[#FECACA]",
    bar: "bg-[#DC2626]",
    badge: "text-[#DC2626] bg-[#FEF2F2]",
    Icon: AlertTriangle,
  },
  high: {
    border: "border-[#FDE68A]",
    bar: "bg-[#D97706]",
    badge: "text-[#D97706] bg-[#FFFBEB]",
    Icon: AlertTriangle,
  },
  medium: {
    border: "border-[#BFDBFE]",
    bar: "bg-[#2563EB]",
    badge: "text-[#2563EB] bg-[#EFF6FF]",
    Icon: BellRing,
  },
  low: {
    border: "border-[#BBF7D0]",
    bar: "bg-[#16A34A]",
    badge: "text-[#16A34A] bg-[#F0FDF4]",
    Icon: CheckCircle2,
  },
};

export default function NotificationPopupStack({
  popups,
  onDismiss,
  onNavigateToIncident,
  onMarkRead,
}) {
  if (!popups || popups.length === 0) return null;

  return (
    <div
      className="fixed top-20 right-5 z-50 flex flex-col gap-2.5 w-96 max-w-[92vw] pointer-events-none"
      aria-live="polite"
      data-testid="live-notification-popups"
    >
      {popups.map((item) => {
        const theme = STYLE_BY_PRIORITY[item.priority] || STYLE_BY_PRIORITY.medium;
        const Icon = theme.Icon;
        return (
          <div
            key={item._popupKey}
            className={`pointer-events-auto rounded-xl bg-white border ${theme.border} shadow-xl overflow-hidden animate-in fade-in slide-in-from-right-4 duration-200`}
            role="status"
          >
            <div className={`h-1 w-full ${theme.bar}`} />
            <div className="p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`p-1.5 rounded-lg ${theme.badge} shrink-0`}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono font-bold uppercase text-[#64748B]">
                        Live {item.recipient_role?.toUpperCase()} Alert
                      </span>
                      <SeverityBadge severity={item.severity} />
                    </div>
                    <div className="text-xs font-bold text-[#142B4A] truncate mt-0.5">
                      {item.title}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDismiss(item._popupKey)}
                  className="p-1 rounded-md text-[#64748B] hover:text-[#142B4A] hover:bg-[#F1F5F9]"
                  aria-label="Dismiss live notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-[11px] text-[#334155] leading-relaxed line-clamp-3">
                {item.message}
              </p>

              <div className="flex items-center justify-between pt-1 text-[11px]">
                <span className="font-mono text-[10px] text-[#64748B]">
                  {item.incident_code ? `Incident ${item.incident_code}` : item.service_slug || "System"}
                </span>
                <div className="flex items-center gap-2">
                  {!item.is_read && (
                    <button
                      type="button"
                      onClick={() => {
                        onMarkRead?.(item.id);
                        onDismiss(item._popupKey);
                      }}
                      className="text-[11px] font-medium text-[#64748B] hover:text-[#142B4A]"
                    >
                      Mark read
                    </button>
                  )}
                  {item.incident_id && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!item.is_read) onMarkRead?.(item.id);
                        onNavigateToIncident?.(item.incident_id);
                        onDismiss(item._popupKey);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-[10px]"
                    >
                      View Incident
                      <ExternalLink className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
