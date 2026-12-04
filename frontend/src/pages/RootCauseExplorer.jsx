import React, { useMemo, useState } from "react";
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
  onOpenCopilot,
  onInvestigate,
  onProposeContract,
  busyAction,
}) {
  const [selectedNodeSlug, setSelectedNodeSlug] = useState(null);

  const flowNodes = useMemo(() => {
    return (topology?.nodes || []).map((n) => {
      const isRoot = n.role === "root_cause";
      const isDownstream = n.role === "downstream_impacted";
      const isHealthy = n.status === "healthy";

      let border = "#CBD5E1";
      let bg = "#FFFFFF";
      let tag = null;
      let tagClass = "";

      if (isRoot) {
        border = "#DC2626";
        bg = "#FEF2F2";
        tag = "PROBABLE ROOT CAUSE";
        tagClass = "text-[#DC2626]";
      } else if (isDownstream) {
        border = "#D97706";
        bg = "#FFFBEB";
        tag = "DOWNSTREAM IMPACTED";
        tagClass = "text-[#D97706]";
      } else if (isHealthy) {
        border = "#16A34A";
        bg = "#F0FDF4";
        tag = "HEALTHY";
        tagClass = "text-[#16A34A]";
      }

      const isSelected = selectedNodeSlug === n.slug;

      return {
        id: n.id,
        position: n.position,
        data: {
          slug: n.slug,
          rawNode: n,
          label: (
            <div className="text-left min-w-[195px]">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`text-[9px] font-bold tracking-wider uppercase ${tagClass || "text-[#64748B]"}`}>
                  {tag || String(n.status || "unknown").toUpperCase()}
                </span>
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-white/80 border border-[#E2E8F0] text-[#64748B]">
                  {n.tier}
                </span>
              </div>
              <div className="text-xs font-bold text-[#142B4A]">{n.label}</div>
              <div className="text-[10px] font-mono text-[#64748B] mt-1.5 grid grid-cols-2 gap-x-2 gap-y-0.5 tabular-nums">
                <span>CPU: {fmtMetric(n.metrics.cpu_pct, "%")}</span>
                <span>MEM: {fmtMetric(n.metrics.memory_pct, "%")}</span>
                <span>LAT: {fmtMetric(n.metrics.latency_ms, "ms")}</span>
                <span>ERR: {fmtMetric(n.metrics.error_rate, "%")}</span>
              </div>
            </div>
          ),
        },
        style: {
          background: bg,
          color: "#172B4D",
          border: `${isSelected ? "2.5px" : "1.5px"} solid ${border}`,
          borderRadius: "12px",
          padding: "10px 12px",
          boxShadow: isSelected
            ? "0 6px 18px rgba(37, 99, 235, 0.18)"
            : "0 2px 6px rgba(20, 43, 74, 0.06)",
          cursor: "pointer",
        },
      };
    });
  }, [topology, selectedNodeSlug]);

  const flowEdges = useMemo(() => {
    return (topology?.edges || []).map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.relationship_type,
      animated: e.animated,
      style: {
        stroke: e.is_cascade_path ? "#DC2626" : "#2563EB",
        strokeWidth: e.is_cascade_path ? 2.4 : 1.5,
      },
      labelStyle: { fill: "#64748B", fontSize: 10, fontWeight: 600 },
      labelBgStyle: { fill: "#FFFFFF", fillOpacity: 0.9 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: e.is_cascade_path ? "#DC2626" : "#2563EB",
      },
    }));
  }, [topology]);

  const selectedNodeObj = useMemo(
    () => (topology?.nodes || []).find((n) => n.slug === selectedNodeSlug) || null,
    [topology, selectedNodeSlug]
  );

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
      <div className="enterprise-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div>
            <h2 className="text-base font-semibold text-[#142B4A]">
              AI Root Cause Explorer &amp; Dependency Topology
            </h2>
            <p className="text-xs text-[#64748B]">
              Interactive dependency graph separating confirmed telemetry evidence from probable unverified hypotheses
            </p>
          </div>
          <select
            aria-label="Select incident for RCA"
            value={selectedIncidentId || ""}
            onChange={(e) => onSelectIncident(Number(e.target.value))}
            className="enterprise-input text-xs px-3 py-2"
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#142B4A] hover:bg-[#1E3A5F] text-white disabled:opacity-50 transition-colors"
            >
              <BrainCircuit className="w-4 h-4" />
              Re-Run Investigation
            </button>
            {onOpenCopilot && (
              <button
                type="button"
                onClick={onOpenCopilot}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0D9488] border border-[#99F6E4] transition-colors"
              >
                Ask AI Copilot
              </button>
            )}
            {probable.recommended_runbook_id &&
              incidentDetail.status !== "resolved" && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() =>
                    onProposeContract(incidentDetail.id, probable.recommended_runbook_id)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50 transition-colors"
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
        <div className="enterprise-card p-3.5 grid grid-cols-2 md:grid-cols-4 gap-2.5">
          {stepperStages.map((st, idx) => (
            <div
              key={st.key}
              className={`px-3 py-2 rounded-lg border flex items-center gap-2.5 text-xs ${
                st.done
                  ? "bg-[#F0FDF4] border-[#BBF7D0] text-[#142B4A]"
                  : "bg-[#F8FAFC] border-[#E2E8F0] text-[#64748B]"
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  st.done
                    ? "bg-[#16A34A] text-white"
                    : "bg-[#E2E8F0] text-[#64748B]"
                }`}
              >
                {idx + 1}
              </span>
              <span className="font-semibold truncate">{st.label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Interactive React Flow Dependency Graph */}
      <div className="enterprise-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#142B4A]">
            Service Dependency Topology (Click node to inspect · Pan &amp; Zoom)
          </h3>
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-medium text-[#64748B]">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" /> Probable Root Cause
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D97706]" /> Downstream Impacted
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" /> Healthy
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-4 h-0.5 bg-[#2563EB]" /> Dependency Edge
            </span>
          </div>
        </div>
        <div className="h-[360px] w-full rounded-xl overflow-hidden bg-[#F8FAFC] border border-[#E2E8F0]">
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            onNodeClick={(_event, node) => setSelectedNodeSlug(node.data?.slug || null)}
            fitView
            proOptions={{ hideAttribution: true }}
          >
            <Background color="#CBD5E1" gap={20} />
            <Controls />
          </ReactFlow>
        </div>

        {selectedNodeObj && (
          <div className="surface-subtle p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="font-bold text-[#142B4A]">{selectedNodeObj.label}</span>
              <span className="font-mono text-[#64748B]">({selectedNodeObj.slug})</span>
              <StatusBadge status={selectedNodeObj.status} />
            </div>
            <div className="font-mono text-[#172B4D] flex flex-wrap gap-4 tabular-nums">
              <span>CPU: {fmtMetric(selectedNodeObj.metrics.cpu_pct, "%")}</span>
              <span>Memory: {fmtMetric(selectedNodeObj.metrics.memory_pct, "%")}</span>
              <span>Latency: {fmtMetric(selectedNodeObj.metrics.latency_ms, "ms")}</span>
              <span>Error Rate: {fmtMetric(selectedNodeObj.metrics.error_rate, "%")}</span>
            </div>
          </div>
        )}
      </div>

      {/* Investigation Synthesis: Confirmed vs Probable vs Contributing Factors */}
      {incidentDetail && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {/* Probable Root Cause Card */}
          <div className="enterprise-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#2563EB]" />
                <h3 className="text-sm font-semibold text-[#142B4A]">Probable Root Cause</h3>
              </div>
              {confidencePct !== null && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
                  {confidencePct}% confidence
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${
                    isVerifiedRoot
                      ? "bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]"
                      : "bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]"
                  }`}
                >
                  {isVerifiedRoot
                    ? "Verified via Remediation"
                    : "Probable Hypothesis (Unverified)"}
                </span>
                <SeverityBadge severity={incidentDetail.severity} />
              </div>
              <p className="text-sm font-semibold text-[#142B4A]">
                {probable.title || incidentDetail.root_cause_summary || "Investigation pending"}
              </p>
              <p className="text-xs text-[#172B4D] leading-relaxed">
                {probable.mechanism ||
                  incidentDetail.investigation_explanation ||
                  "Click Re-Run Investigation to execute multi-signal RCA."}
              </p>
              {probable.recommended_runbook_id && (
                <div className="pt-2 border-t border-[#E2E8F0] text-xs text-[#2563EB] font-mono font-semibold">
                  Recommended Runbook: {probable.recommended_runbook_id}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2">
                Investigation Explanation
              </h4>
              <p className="text-xs text-[#172B4D] leading-relaxed bg-[#F8FAFC] p-3 rounded-lg border border-[#E2E8F0]">
                {incidentDetail.investigation_explanation || "Not yet investigated."}
              </p>
            </div>
          </div>

          {/* Confirmed Evidence Card */}
          <div className="enterprise-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                <h3 className="text-sm font-semibold text-[#142B4A]">
                  Confirmed Evidence ({(incidentDetail.confirmed_evidence || []).length})
                </h3>
              </div>
              <StatusBadge status={incidentDetail.status} />
            </div>

            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {(incidentDetail.confirmed_evidence || []).length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  No confirmed evidence extracted yet. Run AI Investigation.
                </p>
              ) : (
                (incidentDetail.confirmed_evidence || []).map((ev, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#F0FDF4]/60 border border-[#BBF7D0] text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#16A34A] font-mono font-semibold">
                      <span>
                        [{ev.type}] {ev.service}
                      </span>
                      <span>{formatUtcTime(ev.timestamp)}</span>
                    </div>
                    <p className="text-[#172B4D] mt-1 font-mono text-[11px]">{ev.detail}</p>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Contributing Factors & Alternative Hypotheses */}
          <div className="enterprise-card p-5 space-y-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <GitCommit className="w-4 h-4 text-[#D97706]" />
                <h3 className="text-sm font-semibold text-[#142B4A]">
                  Possible Contributing Factors
                </h3>
              </div>
              <div className="space-y-2">
                {(incidentDetail.contributing_factors || []).length === 0 ? (
                  <p className="text-xs text-[#64748B]">No recent deployment/config factors flagged.</p>
                ) : (
                  (incidentDetail.contributing_factors || []).map((cf, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-lg bg-[#FFFBEB]/70 border border-[#FDE68A] text-xs"
                    >
                      <div className="font-semibold text-[#D97706]">{cf.factor}</div>
                      <div className="text-[#172B4D] mt-1">{cf.detail}</div>
                      <div className="text-[11px] text-[#64748B] mt-1">{cf.impact}</div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 mb-2">
                <HelpCircle className="w-4 h-4 text-[#0D9488]" />
                <h3 className="text-sm font-semibold text-[#142B4A]">
                  Alternative Hypotheses
                </h3>
              </div>
              <div className="space-y-2">
                {(incidentDetail.alternative_hypotheses || []).map((alt, i) => (
                  <div
                    key={i}
                    className="surface-subtle p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#142B4A]">{alt.hypothesis}</span>
                      <span className="font-mono font-semibold text-[11px] text-[#2563EB]">
                        {Math.round((alt.confidence || 0) * 100)}%
                      </span>
                    </div>
                    <p className="text-[#64748B] mt-1">{alt.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RCA 2.0 Ranked Candidates, Unknown Evidence & Recommended Steps */}
      {incidentDetail && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="enterprise-card p-5">
            <h3 className="text-sm font-semibold text-[#172554] mb-2">
              Ranked Root-Cause Candidates
            </h3>
            <div className="space-y-2 text-xs">
              {(incidentDetail.root_cause_candidates || []).length === 0 ? (
                <p className="text-[#64748B]">Run investigation to rank candidates.</p>
              ) : (
                (incidentDetail.root_cause_candidates || []).slice(0, 4).map((c, idx) => (
                  <div key={c.service_slug} className="surface-subtle p-2.5">
                    <div className="flex items-center justify-between font-semibold text-[#172554]">
                      <span>
                        #{idx + 1} {c.service_name}
                      </span>
                      <span className="font-mono text-[#2563EB]">score {c.score}</span>
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-1">
                      {(c.evidence_reasons || []).join(" · ") || "No anomalies"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="enterprise-card p-5">
            <h3 className="text-sm font-semibold text-[#172554] mb-2">
              Unknown / Unavailable Evidence
            </h3>
            <ul className="space-y-1.5 text-xs text-[#64748B] list-disc list-inside">
              {(incidentDetail.unknown_evidence || []).length === 0 ? (
                <li>All expected telemetry signals are available.</li>
              ) : (
                (incidentDetail.unknown_evidence || []).map((u, i) => <li key={i}>{u}</li>)
              )}
            </ul>
          </div>

          <div className="enterprise-card p-5">
            <h3 className="text-sm font-semibold text-[#172554] mb-2">
              Recommended Investigation Steps
            </h3>
            <ol className="space-y-1.5 text-xs text-[#1E293B] list-decimal list-inside">
              {(incidentDetail.recommended_steps || []).length === 0 ? (
                <li className="text-[#64748B]">Run AI Investigation to generate next steps.</li>
              ) : (
                (incidentDetail.recommended_steps || []).map((s, i) => <li key={i}>{s}</li>)
              )}
            </ol>
          </div>
        </div>
      )}

      {/* Correlated Logs & Deployments */}
      {incidentDetail && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="enterprise-card p-5">
            <div className="flex items-center gap-2 mb-3">
              <FileCode2 className="w-4 h-4 text-[#2563EB]" />
              <h3 className="text-sm font-semibold text-[#142B4A]">
                Correlated Application &amp; System Logs
              </h3>
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto font-mono text-[11px]">
              {(incidentDetail.logs || []).length === 0 ? (
                <div className="text-xs font-sans text-[#64748B] py-4">
                  No error logs recorded for this incident window.
                </div>
              ) : (
                (incidentDetail.logs || []).map((log) => (
                  <div
                    key={log.id}
                    className="p-2 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-start gap-2"
                  >
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                        log.level === "FATAL" || log.level === "ERROR"
                          ? "bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]"
                          : "bg-[#F1F5F9] text-[#64748B]"
                      }`}
                    >
                      {log.level}
                    </span>
                    <span className="text-[#2563EB] font-semibold shrink-0">{log.service_slug}</span>
                    <span className="text-[#172B4D] flex-1">{log.message}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="enterprise-card p-5">
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="w-4 h-4 text-[#D97706]" />
              <h3 className="text-sm font-semibold text-[#142B4A]">
                Recent Deployment &amp; Configuration Changes
              </h3>
            </div>
            <div className="space-y-2">
              {(incidentDetail.deployments || []).map((dep) => (
                <div
                  key={dep.id}
                  className="surface-subtle p-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#142B4A]">
                      {dep.service_name} · <span className="font-mono text-[#2563EB]">{dep.version}</span>
                    </span>
                    <span className="text-[11px] text-[#64748B] font-mono">
                      by {dep.deployed_by}
                    </span>
                  </div>
                  <p className="text-[#172B4D] mt-1">{dep.change_summary}</p>
                  {dep.config_diff && (
                    <pre className="mt-1.5 p-2 rounded bg-white border border-[#E2E8F0] text-[11px] text-[#D97706] font-mono overflow-x-auto">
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
