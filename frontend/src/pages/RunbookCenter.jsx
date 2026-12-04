import React, { useState } from "react";
import { BookOpen, CheckCircle2, Clock, Eye, Play, RotateCcw, Shield, Terminal } from "lucide-react";
import { RiskBadge, StatusBadge, formatUtcTime } from "../components/Badges";

export default function RunbookCenter({
  runbooks,
  services,
  onExecuteRunbook,
  busyAction,
}) {
  const [selectedCode, setSelectedCode] = useState("RB-001");
  const [targetService, setTargetService] = useState("payment-service");
  const [lastExecution, setLastExecution] = useState(null);

  const selected =
    (runbooks || []).find((r) => r.runbook_id === selectedCode) || (runbooks || [])[0];

  const handleRun = async (rbCode = selected?.runbook_id) => {
    if (!rbCode) return;
    setSelectedCode(rbCode);
    const res = await onExecuteRunbook(rbCode, targetService);
    setLastExecution(res);
  };

  const targetServiceObj = (services || []).find((s) => s.slug === targetService);

  return (
    <div className="space-y-5">
      <div className="enterprise-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-[#142B4A]">
            Runbook Center (8 Predefined SRE Runbooks)
          </h2>
          <p className="text-xs text-[#64748B]">
            Standardized diagnostic, remediation, verification, and rollback procedures with execution telemetry
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Target service for runbook"
            value={targetService}
            onChange={(e) => setTargetService(e.target.value)}
            className="enterprise-input text-xs px-3 py-2"
          >
            {(services || []).map((s) => (
              <option key={s.id} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busyAction || !selected}
            onClick={() => handleRun(selected?.runbook_id)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs disabled:opacity-50 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            Execute {selected?.runbook_id}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Runbook Cards List */}
        <div className="enterprise-card p-4 xl:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto">
          {(runbooks || []).map((rb) => {
            const active = selected?.runbook_id === rb.runbook_id;
            const totalRuns = (rb.success_count || 0) + (rb.failure_count || 0);
            const execStatus = totalRuns === 0 ? "unknown" : rb.failure_count > 0 && rb.success_count === 0 ? "rolled_back" : "succeeded";
            return (
              <div
                key={rb.runbook_id}
                className={`p-3.5 rounded-xl border transition-all ${
                  active
                    ? "bg-[#EFF6FF] border-[#2563EB]"
                    : "bg-[#F8FAFC] border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#2563EB]">
                      {rb.runbook_id}
                    </span>
                    <RiskBadge risk={rb.risk_level} />
                  </div>
                  <StatusBadge status={execStatus} />
                </div>

                <div className="text-sm font-semibold text-[#142B4A] mt-1.5">{rb.name}</div>
                <p className="text-xs text-[#64748B] mt-1 line-clamp-2">{rb.description}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[#E2E8F0]/80 text-[11px] text-[#64748B]">
                  <span className="font-mono">
                    Types: {(rb.incident_types || []).slice(0, 2).join(", ")}
                  </span>
                  <span className="flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3" />
                    {rb.last_executed_at ? formatUtcTime(rb.last_executed_at) : "Never"}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 mt-2.5">
                  <span className="text-[11px] font-mono font-semibold text-[#16A34A]">
                    {rb.success_rate}% success ({totalRuns} runs)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCode(rb.runbook_id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-white hover:bg-[#F1F5F9] text-[#142B4A] border border-[#E2E8F0]"
                    >
                      <Eye className="w-3 h-3" />
                      View
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => handleRun(rb.runbook_id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50"
                    >
                      <Play className="w-3 h-3" />
                      Execute
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Runbook Specification & Execution Log */}
        <div className="enterprise-card p-5 xl:col-span-7 space-y-4">
          {!selected ? (
            <div className="py-12 text-center text-[#64748B] text-sm">Loading runbooks...</div>
          ) : (
            <>
              <div className="border-b border-[#E2E8F0] pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-[#2563EB]" />
                    <span className="font-mono text-sm font-bold text-[#2563EB]">
                      {selected.runbook_id}
                    </span>
                    <RiskBadge risk={selected.risk_level} />
                  </div>
                  <span className="text-xs font-mono font-semibold text-[#16A34A]">
                    {selected.success_count} passed · {selected.failure_count} failed (
                    {selected.success_rate}%)
                  </span>
                </div>
                <h3 className="text-base font-semibold text-[#142B4A] mt-2">
                  {selected.name}
                </h3>
                <p className="text-xs text-[#172B4D] mt-1">{selected.description}</p>
                <div className="flex flex-wrap items-center gap-3 mt-3 text-[11px]">
                  <span className="text-[#64748B]">Associated Target:</span>
                  <span className="px-2 py-0.5 rounded bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4] font-semibold">
                    {targetServiceObj?.name || targetService}
                  </span>
                  <span className="text-[#64748B]">Timeout:</span>
                  <span className="font-mono font-semibold text-[#172B4D]">
                    {selected.timeout_sec || 120}s
                  </span>
                  <span className="text-[#64748B]">Required Perms:</span>
                  <span className="font-mono text-[#2563EB]">
                    {(selected.required_permissions || ["sre:execute"]).join(", ")}
                  </span>
                  <span className="text-[#64748B]">Last Executed:</span>
                  <span className="font-mono text-[#172B4D]">
                    {selected.last_executed_at ? formatUtcTime(selected.last_executed_at) : "Never"}
                  </span>
                </div>
                {selected.failure_handling && (
                  <p className="text-[11px] text-[#64748B] mt-2">
                    <span className="font-semibold text-[#142B4A]">Failure Handling:</span>{" "}
                    {selected.failure_handling}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {(selected.incident_types || []).map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE] font-mono text-[11px]"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <StepBlock
                  title="Trigger Conditions"
                  icon={Shield}
                  accent="text-[#2563EB]"
                  items={selected.trigger_conditions || selected.incident_types}
                />
                <StepBlock
                  title="Preconditions"
                  icon={Shield}
                  accent="text-[#D97706]"
                  items={selected.preconditions}
                />
                <StepBlock
                  title="Diagnostic Steps"
                  icon={Terminal}
                  accent="text-[#2563EB]"
                  items={selected.diagnostic_steps}
                />
                <StepBlock
                  title="Remediation Steps"
                  icon={Play}
                  accent="text-[#0D9488]"
                  items={selected.remediation_steps}
                />
                <StepBlock
                  title="Success Criteria / Verification"
                  icon={CheckCircle2}
                  accent="text-[#16A34A]"
                  items={selected.success_criteria || selected.verification_checks}
                />
                <StepBlock
                  title="Rollback Strategy"
                  icon={RotateCcw}
                  accent="text-[#DC2626]"
                  items={selected.rollback_steps}
                />
              </div>

              {lastExecution && lastExecution.runbook?.runbook_id === selected.runbook_id && (
                <div
                  className={`p-3.5 rounded-xl border space-y-2 ${
                    lastExecution.verified === false
                      ? "bg-[#FEF2F2] border-[#FECACA]"
                      : "bg-[#F0FDF4] border-[#BBF7D0]"
                  }`}
                >
                  <div
                    className={`text-xs font-semibold ${
                      lastExecution.verified === false ? "text-[#DC2626]" : "text-[#16A34A]"
                    }`}
                  >
                    {lastExecution.verified === false
                      ? `Verification Not Done / Failed (${lastExecution.service?.name})`
                      : `Execution & Verification Passed (${lastExecution.service?.name})`}
                  </div>
                  {lastExecution.message && (
                    <div className="text-[11px] text-[#172B4D]">{lastExecution.message}</div>
                  )}
                  <div className="space-y-1 font-mono text-[11px]">
                    {(lastExecution.logs || []).map((l, i) => (
                      <div key={i} className="text-[#172B4D]">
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function StepBlock({ title, icon: Icon, accent, items }) {
  return (
    <div className="surface-subtle p-3.5">
      <div className="flex items-center gap-2 mb-2">
        <Icon className={`w-3.5 h-3.5 ${accent}`} />
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#142B4A]">
          {title}
        </h4>
      </div>
      <ul className="space-y-1.5 text-xs text-[#172B4D] list-disc list-inside">
        {(items || []).map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
