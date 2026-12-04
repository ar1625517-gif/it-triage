import React, { useMemo, useState } from "react";
import {
  AlertOctagon,
  Check,
  CheckCircle2,
  FileCheck2,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { RiskBadge, StatusBadge, formatUtcTime } from "../components/Badges";

export default function RemediationApprovals({
  contracts,
  onApproveContract,
  onRejectContract,
  busyAction,
}) {
  const [approverName, setApproverName] = useState("arjun.sre");
  const [note, setNote] = useState("Preconditions & blast radius verified safe.");
  const [tab, setTab] = useState("all");

  const allContracts = contracts || [];
  const pendingContracts = allContracts.filter((c) => c.approval_status === "pending");
  const approvedContracts = allContracts.filter(
    (c) => c.approval_status === "approved" || c.approval_status === "auto_approved"
  );
  const rejectedContracts = allContracts.filter((c) => c.approval_status === "rejected");
  const historyContracts = allContracts.filter(
    (c) => c.execution_status !== "pending"
  );

  const displayed = useMemo(() => {
    if (tab === "pending") return pendingContracts;
    if (tab === "approved") return approvedContracts;
    if (tab === "rejected") return rejectedContracts;
    if (tab === "history") return historyContracts;
    return allContracts;
  }, [tab, allContracts, pendingContracts, approvedContracts, rejectedContracts, historyContracts]);

  const tabs = [
    { id: "all", label: `All Contracts (${allContracts.length})` },
    { id: "pending", label: `Pending Approvals (${pendingContracts.length})` },
    { id: "approved", label: `Approved Actions (${approvedContracts.length})` },
    { id: "rejected", label: `Rejected Actions (${rejectedContracts.length})` },
    { id: "history", label: `Remediation History (${historyContracts.length})` },
  ];

  return (
    <div className="space-y-5">
      <div className="enterprise-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#142B4A]">
              Remediation Contracts &amp; Human-in-the-Loop Governance
            </h2>
            <p className="text-xs text-[#64748B]">
              Risk-evaluated execution contracts with blast-radius scoring, approval gates, and automated verification
            </p>
          </div>
          <div className="flex items-center gap-3">
            <input
              type="text"
              aria-label="Operator name"
              value={approverName}
              onChange={(e) => setApproverName(e.target.value)}
              placeholder="Approver handle"
              className="enterprise-input text-xs px-3 py-2"
            />
            <span className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A]">
              {pendingContracts.length} Pending Approval
            </span>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E2E8F0]">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                tab === t.id
                  ? "bg-[#EFF6FF] text-[#142B4A] border border-[#BFDBFE]"
                  : "bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F0] hover:text-[#142B4A]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Contracts List */}
      <div className="space-y-4">
        {displayed.length === 0 ? (
          <div className="enterprise-card p-8 text-center text-sm text-[#64748B]">
            No remediation contracts in this view. Investigate an incident to propose one.
          </div>
        ) : (
          displayed.map((ctr) => {
            const isPending = ctr.approval_status === "pending";
            return (
              <div
                key={ctr.id}
                className={`enterprise-card p-5 space-y-4 ${
                  isPending ? "border-[#F59E0B] border-l-4 border-l-[#D97706]" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FileCheck2 className="w-4 h-4 text-[#2563EB]" />
                      <span className="font-mono text-sm font-bold text-[#142B4A]">
                        {ctr.contract_code}
                      </span>
                      <span className="font-mono text-xs font-semibold text-[#2563EB]">
                        {ctr.incident_code} · {ctr.runbook_code}
                      </span>
                      <RiskBadge risk={ctr.risk_level} />
                      <span className="text-xs font-mono text-[#64748B]">
                        Risk Score: {ctr.risk_score}/100
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-[#142B4A] mt-2">
                      {ctr.proposed_action}
                    </h3>
                    <p className="text-xs text-[#64748B] mt-1">
                      Blast Radius: <span className="text-[#172B4D] font-medium">{ctr.blast_radius}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={ctr.approval_status} />
                    <StatusBadge status={ctr.execution_status} />
                  </div>
                </div>

                {/* Preconditions Checked */}
                {(ctr.preconditions_checked || []).length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {(ctr.preconditions_checked || []).map((p, idx) => (
                      <div
                        key={idx}
                        className="surface-subtle p-2.5 text-xs flex items-center gap-2"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                        <span className="text-[#172B4D]">{p.condition}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Human Approval Gate Actions */}
                {isPending && (
                  <div className="p-3.5 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[#92400E] font-medium">
                      <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0" />
                      <span>
                        Risk threshold requires human authorization before executing {ctr.runbook_code}.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Approval note..."
                        className="enterprise-input text-xs px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          onApproveContract(ctr.id, {
                            approver: approverName || "sre-oncall",
                            note,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#16A34A] hover:bg-[#15803D] text-white disabled:opacity-50 transition-colors"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve &amp; Execute
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() =>
                          onRejectContract(ctr.id, {
                            actor: approverName || "sre-oncall",
                            reason: note || "Rejected by SRE governance check",
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#DC2626] hover:bg-[#B91C1C] text-white disabled:opacity-50 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject &amp; Escalate
                      </button>
                    </div>
                  </div>
                )}

                {/* Execution & Verification Logs */}
                {(ctr.execution_logs || []).length > 0 && (
                  <div className="surface-subtle p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#142B4A] flex items-center gap-1.5">
                        {ctr.verification_result?.verified ? (
                          <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                        ) : (
                          <AlertOctagon className="w-4 h-4 text-[#D97706]" />
                        )}
                        Execution &amp; Verification Trace
                      </span>
                      <span className="text-[11px] font-mono text-[#64748B]">
                        {ctr.approved_by ? `Authorized by ${ctr.approved_by}` : ""} ·{" "}
                        {formatUtcTime(ctr.completed_at || ctr.created_at)}
                      </span>
                    </div>
                    <div className="space-y-1 font-mono text-[11px] max-h-40 overflow-y-auto">
                      {(ctr.execution_logs || []).map((l, idx) => (
                        <div key={idx} className="text-[#172B4D]">
                          <span className="text-[#2563EB] font-semibold">[{l.phase}]</span> {l.step} —{" "}
                          <span
                            className={`font-semibold ${
                              l.status === "failed" ? "text-[#DC2626]" : "text-[#16A34A]"
                            }`}
                          >
                            {l.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
