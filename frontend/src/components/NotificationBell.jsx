import React, { useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, ExternalLink, Inbox } from "lucide-react";
import { SeverityBadge, formatUtcTime } from "./Badges";

const PRIORITY_DOT = {
  critical: "bg-[#DC2626]",
  high: "bg-[#D97706]",
  medium: "bg-[#2563EB]",
  low: "bg-[#16A34A]",
};

export default function NotificationBell({
  notifications,
  unreadCount,
  role,
  onMarkRead,
  onMarkAllRead,
  onNavigateToIncident,
  onOpenCenter,
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const recent = (notifications || []).slice(0, 8);

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open notifications dropdown"
        className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white hover:bg-[#F8FAFC] text-[#142B4A] border border-[#E2E8F0] transition-colors"
      >
        <Bell className="w-4 h-4 text-[#142B4A]" />
        {unreadCount > 0 && (
          <span
            data-testid="unread-notification-badge"
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white font-mono text-[10px] font-bold flex items-center justify-center shadow-xs"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-96 max-w-[92vw] rounded-2xl bg-white border border-[#E2E8F0] shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#FAFCFF] flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-[#142B4A] flex items-center gap-2">
                Notifications
                <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] font-mono text-[10px]">
                  {role?.toUpperCase()}
                </span>
              </div>
              <div className="text-[11px] text-[#64748B]">
                {unreadCount} unread alert{unreadCount === 1 ? "" : "s"}
              </div>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#2563EB] hover:bg-[#EFF6FF]"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#F1F5F9]">
            {recent.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[#64748B] flex flex-col items-center gap-2">
                <Inbox className="w-5 h-5 text-[#94A3B8]" />
                No notifications for your account yet.
              </div>
            ) : (
              recent.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    if (!n.is_read) onMarkRead(n.id);
                    if (n.incident_id) {
                      onNavigateToIncident(n.incident_id);
                    }
                    setOpen(false);
                  }}
                  className={`w-full text-left px-4 py-3 hover:bg-[#F8FAFC] transition-colors flex items-start gap-2.5 ${
                    n.is_read ? "opacity-75" : "bg-[#EFF6FF]/40"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                      n.is_read ? "bg-[#CBD5E1]" : PRIORITY_DOT[n.priority] || "bg-[#2563EB]"
                    }`}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#142B4A] truncate">
                        {n.title}
                      </span>
                      <SeverityBadge severity={n.severity} />
                    </div>
                    <p className="text-[11px] text-[#475569] line-clamp-2">{n.message}</p>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#64748B]">
                      <span>{formatUtcTime(n.updated_at || n.created_at)}</span>
                      <div className="flex items-center gap-2">
                        {n.occurrence_count > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]">
                            x{n.occurrence_count}
                          </span>
                        )}
                        {n.incident_code && (
                          <span className="text-[#2563EB] inline-flex items-center gap-0.5">
                            {n.incident_code}
                            <ExternalLink className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="px-4 py-2.5 border-t border-[#E2E8F0] bg-[#FAFCFF] flex justify-between items-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenCenter();
              }}
              className="w-full py-1.5 rounded-lg text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] transition-colors"
            >
              Open Full Notification Center
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
