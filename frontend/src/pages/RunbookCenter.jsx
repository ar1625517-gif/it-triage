import React, { useState } from "react";
import { BookOpen, CheckCircle2, Play, RotateCcw, Shield, Terminal } from "lucide-react";
import { RiskBadge } from "../components/Badges";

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

  const handleRun = async () => {
    if (!selected) return;
    const res = await onExecuteRunbook(selected.runbook_id, targetService);
    setLastExecution(res);
  };

  return (
    <div className="space-y-5">
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Runbook Center (8 Predefined SRE Runbooks)
          </h2>
          <p className="text-xs text-slate-400">
            Standardized diagnostic, remediation, verification, and rollback procedures with success telemetry
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Target service for runbook"
            value={targetService}
            onChange={(e) => setTargetService(e.target.value)}
            className="bg-[#090D16] border border-[#242E49] text-slate-200 text-xs rounded-lg px-3 py-2"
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
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            Execute {selected?.runbook_id}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Runbook List */}
        <div className="glass-panel p-4 xl:col-span-5 space-y-2.5 max-h-[650px] overflow-y-auto">
          {(runbooks || []).map((rb) => {
            const active = selected?.runbook_id === rb.runbook_id;
            return (
              <button
                key={rb.runbook_id}
                type="button"
                onClick={() => setSelectedCode(rb.runbook_id)}
                className={`w-full text-left p-3.5 rounded-xl border transition-all ${
                  active
                    ? "bg-violet-500/10 border-violet-500/50"
                    : "bg-[#090C15] border-[#1A2237] hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-blue-300">
                    {rb.runbook_id}
                  </span>
                  <RiskBadge risk={rb.risk_level} />
                </div>
                <div className="text-sm font-semibold text-slate-100 mt-1.5">{rb.name}</div>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2">{rb.description}</p>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 font-mono">
                  <span>Success rate: {rb.success_rate}%</span>
                  <span>Est: {rb.estimated_duration_sec}s</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Runbook Specification & Execution Log */}
        <div className="glass-panel p-5 xl:col-span-7 space-y-4">
          {!selected ? (
            <div className="py-12 text-center text-slate-400 text-sm">Loading runbooks...</div>
          ) : (
            <>
              <div className="border-b border-[#1E263D] pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-violet-400" />
                    <span className="font-mono text-sm font-bold text-blue-300">
                      {selected.runbook_id}
                    </span>
                    <RiskBadge risk={selected.risk_level} />
                  </div>
                  <span className="text-xs font-mono text-emerald-400">
                    {selected.success_count} passed · {selected.failure_count} failed (
                    {selected.success_rate}%)
                  </span>
                </div>
                <h3 className="text-base font-semibold text-slate-100 mt-2">
                  {selected.name}
                </h3>
                <p className="text-xs text-slate-300 mt-1">{selected.description}</p>
                <div className="flex flex-wrap gap-1.5 mt-3">
                  {(selected.incident_types || []).map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/25 font-mono text-[11px]"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <StepBlock
                  title="Preconditions"
                  icon={Shield}
                  accent="text-amber-400"
                  items={selected.preconditions}
                />
                <StepBlock
                  title="Diagnostic Steps"
                  icon={Terminal}
                  accent="text-sky-400"
                  items={selected.diagnostic_steps}
                />
                <StepBlock
                  title="Remediation Steps"
                  icon={Play}
                  accent="text-violet-400"
                  items={selected.remediation_steps}
                />
                <StepBlock
                  title="Verification Checks"
                  icon={CheckCircle2}
                  accent="text-emerald-400"
                  items={selected.verification_checks}
                />
              </div>

              <StepBlock
                title="Rollback & Escalation Steps"
                icon={RotateCcw}
                accent="text-rose-400"
                items={selected.rollback_steps}
              />

              {lastExecution && lastExecution.runbook?.runbook_id === selected.runbook_id && (
                <div className="p-3.5 rounded-xl bg-[#070A12] border border-emerald-500/30 space-y-2">
                  <div className="text-xs font-semibold text-emerald-400">
                    Execution Output ({lastExecution.service?.name})
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {(lastExecution.logs || []).map((l, i) => (
                      <div key={i} className="text-slate-300">
                        <span className="text-violet-400">[{l.phase}]</span> {l.step} —{" "}
                        <span className="text-emerald-400">{l.status}</span>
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
    <div className="p-3.5 rounded-xl bg-[#090C15] border border-[#192136]">
      <div className="flex items-center gap-2 mb-2">
        <Icon className={`w-3.5 h-3.5 ${accent}`} />
        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          {title}
        </h4>
      </div>
      <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside">
        {(items || []).map((item, idx) => (
          <li key={idx}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
