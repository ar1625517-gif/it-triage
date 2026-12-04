import React, { useState } from "react";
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

  const pendingContracts = (contracts || []).filter(
    (c) => c.approval_status === "pending"
  );

  return (
    <div className="space-y-5">
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Remediation Contracts & Human-in-the-Loop Governance
          </h2>
          <p className="text-xs text-slate-400">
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
            className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-3 py-2 text-slate-200"
          />
          <span className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            {pendingContracts.length} Pending Approval
          </span>
        </div>
      </div>

      {/* Contracts Grid */}
      <div className="space-y-4">
        {(contracts || []).length === 0 ? (
          <div className="glass-panel p-8 text-center text-sm text-slate-400">
            No remediation contracts created yet. Investigate an incident to propose one.
          </div>
        ) : (
          (contracts || []).map((ctr) => {
            const isPending = ctr.approval_status === "pending";
            return (
              <div
                key={ctr.id}
                className={`glass-panel p-5 space-y-4 ${
                  isPending ? "border-amber-500/40" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FileCheck2 className="w-4 h-4 text-violet-400" />
                      <span className="font-mono text-sm font-bold text-violet-300">
                        {ctr.contract_code}
                      </span>
                      <span className="font-mono text-xs text-blue-300">
                        {ctr.incident_code} · {ctr.runbook_code}
                      </span>
                      <RiskBadge risk={ctr.risk_level} />
                      <span className="text-xs font-mono text-slate-300">
                        Risk Score: {ctr.risk_score}/100
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-slate-100 mt-2">
                      {ctr.proposed_action}
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">
                      Blast Radius: <span className="text-slate-200">{ctr.blast_radius}</span>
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
                        className="p-2.5 rounded-lg bg-[#090C15] border border-[#192136] text-xs flex items-center gap-2"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="text-slate-200">{p.condition}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Human Approval Gate Actions */}
                {isPending && (
                  <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/30 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-amber-200">
                      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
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
                        className="bg-[#090D16] border border-[#242E49] text-xs rounded-lg px-2.5 py-1.5 text-slate-200"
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Approve & Execute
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600/80 hover:bg-rose-600 text-white disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" />
                        Reject & Escalate
                      </button>
                    </div>
                  </div>
                )}

                {/* Execution & Verification Logs */}
                {(ctr.execution_logs || []).length > 0 && (
                  <div className="p-3 rounded-xl bg-[#070A12] border border-[#192136] space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                        {ctr.verification_result?.verified ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <AlertOctagon className="w-4 h-4 text-amber-400" />
                        )}
                        Execution & Verification Trace
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {ctr.approved_by ? `Authorized by ${ctr.approved_by}` : ""} ·{" "}
                        {formatUtcTime(ctr.completed_at || ctr.created_at)}
                      </span>
                    </div>
                    <div className="space-y-1 font-mono text-[11px] max-h-40 overflow-y-auto">
                      {(ctr.execution_logs || []).map((l, idx) => (
                        <div key={idx} className="text-slate-300">
                          <span className="text-blue-400">[{l.phase}]</span> {l.step} —{" "}
                          <span
                            className={
                              l.status === "failed" ? "text-rose-400" : "text-emerald-400"
                            }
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
