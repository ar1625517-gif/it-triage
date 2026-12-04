import React, { useMemo } from "react";
import { Background, Controls, MarkerType, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  FileCode2,
  GitCommit,
  HelpCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { SeverityBadge, StatusBadge, fmtMetric, formatUtcTime } from "../components/Badges";

export default function RootCauseExplorer({
  incidents,
  selectedIncidentId,
  incidentDetail,
  topology,
  onSelectIncident,
  onInvestigate,
  onProposeContract,
  busyAction,
}) {
  const flowNodes = useMemo(() => {
    return (topology?.nodes || []).map((n) => {
      const isRoot = n.role === "root_cause";
      const isDownstream = n.role === "downstream_impacted";

      let border = "#1E263D";
      let bg = "#0C111E";
      let tag = null;
      if (isRoot) {
        border = "#F43F5E";
        bg = "#250D17";
        tag = "PROBABLE ROOT CAUSE";
      } else if (isDownstream) {
        border = "#F59E0B";
        bg = "#24190A";
        tag = "DOWNSTREAM IMPACT";
      } else if (n.status === "healthy") {
        border = "#10B981";
      }

      return {
        id: n.id,
        position: n.position,
        data: {
          label: (
            <div className="text-left min-w-[170px]">
              {tag && (
                <div
                  className={`text-[9px] font-bold tracking-wider uppercase mb-1 ${
                    isRoot ? "text-rose-400" : "text-amber-400"
                  }`}
                >
                  {tag}
                </div>
              )}
              <div className="text-xs font-semibold text-slate-100">{n.label}</div>
              <div className="text-[10px] font-mono text-slate-400 mt-1">
                CPU {fmtMetric(n.metrics.cpu_pct, "%")} · {fmtMetric(n.metrics.latency_ms, "ms")} · ERR {fmtMetric(n.metrics.error_rate, "%")}
              </div>
            </div>
          ),
        },
        style: {
          background: bg,
          color: "#F1F5F9",
          border: `1.5px solid ${border}`,
          borderRadius: "10px",
          padding: "8px 10px",
          boxShadow: isRoot ? "0 0 18px rgba(244,63,94,0.28)" : "none",
        },
      };
    });
  }, [topology]);

  const flowEdges = useMemo(() => {
    return (topology?.edges || []).map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.relationship_type,
      animated: e.animated,
      style: {
        stroke: e.is_cascade_path ? "#F43F5E" : "#3B82F6",
        strokeWidth: e.is_cascade_path ? 2.4 : 1.5,
      },
      labelStyle: { fill: "#94A3B8", fontSize: 10 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: e.is_cascade_path ? "#F43F5E" : "#3B82F6",
      },
    }));
  }, [topology]);

  const probable = incidentDetail?.probable_cause || {};
  const confidencePct = incidentDetail?.confidence_score
    ? Math.round(incidentDetail.confidence_score * 100)
    : null;
  const isVerifiedRoot = probable.verification_status === "verified_by_remediation";

  const stepperStages = [
    { key: "detected", label: "Detected", done: Boolean(incidentDetail) },
    {
      key: "investigated",
      label: "RCA Identified",
      done: Boolean(incidentDetail?.root_cause_summary),
    },
    {
      key: "contract",
      label: "Contract Proposed",
      done: Boolean(incidentDetail?.contracts?.length),
    },
    {
      key: "resolved",
      label: "Verified & Resolved",
      done: incidentDetail?.status === "resolved",
    },
  ];

  return (
    <div className="space-y-5">
      {/* Top Incident Picker & Actions */}
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              AI Root Cause Explorer &amp; Dependency Graph
            </h2>
            <p className="text-xs text-slate-400">
              Separates confirmed telemetry evidence from probable unverified hypotheses
            </p>
          </div>
          <select
            aria-label="Select incident for RCA"
            value={selectedIncidentId || ""}
            onChange={(e) => onSelectIncident(Number(e.target.value))}
            className="bg-[#060911] border border-slate-700/80 text-slate-200 text-xs rounded-lg px-3 py-2"
          >
            {(incidents || []).map((inc) => (
              <option key={inc.id} value={inc.id}>
                {inc.code} [{inc.severity}] — {inc.title}
              </option>
            ))}
          </select>
        </div>

        {incidentDetail && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => onInvestigate(incidentDetail.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50 transition-colors"
            >
              <BrainCircuit className="w-4 h-4" />
              Re-Run Investigation
            </button>
            {probable.recommended_runbook_id &&
              incidentDetail.status !== "resolved" && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    onProposeContract(incidentDetail.id, probable.recommended_runbook_id)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Create Contract ({probable.recommended_runbook_id})
                </button>
              )}
          </div>
        )}
      </div>

      {/* Autonomous Lifecycle Stepper */}
      {incidentDetail && (
        <div className="glass-panel p-3.5 grid grid-cols-2 md:grid-cols-4 gap-2.5">
          {stepperStages.map((st, idx) => (
            <div
              key={st.key}
              className={`px-3 py-2 rounded-lg border flex items-center gap-2.5 text-xs ${
                st.done
                  ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
                  : "bg-[#070B13] border-slate-800 text-slate-400"
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  st.done
                    ? "bg-emerald-500/25 text-emerald-300"
                    : "bg-slate-800 text-slate-400"
                }`}
              >
                {idx + 1}
              </span>
              <span className="font-medium truncate">{st.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* React Flow Dependency Graph */}
      <div className="glass-panel p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Interactive Service Dependency Topology
          </h3>
          <div className="flex items-center gap-4 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Probable Root Cause
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Downstream Impacted
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Healthy
            </span>
          </div>
        </div>
        <div className="h-[340px] w-full rounded-xl overflow-hidden bg-[#06080F] border border-[#1A2237]">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#1B2338" gap={20} />
            <Controls />
          </ReactFlow>
        </div>
      </div>

      {/* Investigation Synthesis: Confirmed vs Probable vs Contributing Factors */}
      {incidentDetail && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {/* Probable Root Cause Card */}
          <div className="glass-panel p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-violet-400" />
                <h3 className="text-sm font-semibold text-slate-100">Probable Root Cause</h3>
              </div>
              {confidencePct !== null && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-violet-500/20 text-violet-300 border border-violet-500/30">
                  {confidencePct}% confidence
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#090C15] border border-violet-500/30 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                    isVerifiedRoot
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  {isVerifiedRoot
                    ? "Verified via Remediation"
                    : "Probable Hypothesis (Unverified)"}
                </span>
                <SeverityBadge severity={incidentDetail.severity} />
              </div>
              <p className="text-sm font-semibold text-slate-100">
                {probable.title || incidentDetail.root_cause_summary || "Investigation pending"}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed">
                {probable.mechanism ||
                  incidentDetail.investigation_explanation ||
                  "Click Re-Run Investigation to execute multi-signal RCA."}
              </p>
              {probable.recommended_runbook_id && (
                <div className="pt-2 border-t border-[#1A2237] text-xs text-blue-300 font-mono">
                  Recommended Runbook: {probable.recommended_runbook_id}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Investigation Explanation
              </h4>
              <p className="text-xs text-slate-300 leading-relaxed bg-[#090C15] p-3 rounded-lg border border-[#192136]">
                {incidentDetail.investigation_explanation || "Not yet investigated."}
              </p>
            </div>
          </div>

          {/* Confirmed Evidence Card */}
          <div className="glass-panel p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Confirmed Evidence ({(incidentDetail.confirmed_evidence || []).length})
                </h3>
              </div>
              <StatusBadge status={incidentDetail.status} />
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {(incidentDetail.confirmed_evidence || []).length === 0 ? (
                <p className="text-xs text-slate-400">
                  No confirmed evidence extracted yet. Run AI Investigation.
                </p>
              ) : (
                (incidentDetail.confirmed_evidence || []).map((ev, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#090C15] border border-emerald-500/20 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] text-emerald-400 font-mono">
                      <span>
                        [{ev.type}] {ev.service}
                      </span>
                      <span>{formatUtcTime(ev.timestamp)}</span>
                    </div>
                    <p className="text-slate-200 mt-1 font-mono text-[11px]">{ev.detail}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Contributing Factors & Alternative Hypotheses */}
          <div className="glass-panel p-5 space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <GitCommit className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Possible Contributing Factors
                </h3>
              </div>
              <div className="space-y-2">
                {(incidentDetail.contributing_factors || []).length === 0 ? (
                  <p className="text-xs text-slate-400">No recent deployment/config factors flagged.</p>
                ) : (
                  (incidentDetail.contributing_factors || []).map((cf, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-lg bg-[#090C15] border border-amber-500/20 text-xs"
                    >
                      <div className="font-semibold text-amber-300">{cf.factor}</div>
                      <div className="text-slate-300 mt-1">{cf.detail}</div>
                      <div className="text-[11px] text-slate-400 mt-1">{cf.impact}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 mb-2">
                <HelpCircle className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Alternative Hypotheses
                </h3>
              </div>
              <div className="space-y-2">
                {(incidentDetail.alternative_hypotheses || []).map((alt, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-lg bg-[#090C15] border border-[#192136] text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-200">{alt.hypothesis}</span>
                      <span className="font-mono text-[11px] text-sky-400">
                        {Math.round((alt.confidence || 0) * 100)}%
                      </span>
                    </div>
                    <p className="text-slate-400 mt-1">{alt.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Correlated Logs & Deployments */}
      {incidentDetail && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="glass-panel p-5">
            <div className="flex items-center gap-2 mb-3">
              <FileCode2 className="w-4 h-4 text-blue-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Correlated Application & System Logs
              </h3>
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto font-mono text-[11px]">
              {(incidentDetail.logs || []).map((log) => (
                <div
                  key={log.id}
                  className="p-2 rounded bg-[#070A12] border border-[#161D30] flex items-start gap-2"
                >
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 ${
                      log.level === "FATAL" || log.level === "ERROR"
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-slate-700/40 text-slate-300"
                    }`}
                  >
                    {log.level}
                  </span>
                  <span className="text-violet-300 shrink-0">{log.service_slug}</span>
                  <span className="text-slate-300 flex-1">{log.message}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel p-5">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Recent Deployment & Configuration Changes
              </h3>
            </div>
            <div className="space-y-2">
              {(incidentDetail.deployments || []).map((dep) => (
                <div
                  key={dep.id}
                  className="p-3 rounded-lg bg-[#090C15] border border-[#192136] text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-100">
                      {dep.service_name} · <span className="font-mono text-violet-300">{dep.version}</span>
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono">
                      by {dep.deployed_by}
                    </span>
                  </div>
                  <p className="text-slate-300 mt-1">{dep.change_summary}</p>
                  {dep.config_diff && (
                    <pre className="mt-1.5 p-2 rounded bg-[#06080E] text-[11px] text-amber-300 font-mono overflow-x-auto">
                      {dep.config_diff}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
