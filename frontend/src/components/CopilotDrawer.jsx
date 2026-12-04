import React, { useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";

const QUICK_QUESTIONS = [
  "Why did this incident occur?",
  "Which service is the probable root cause?",
  "What evidence supports this diagnosis?",
  "Which services are affected?",
  "Which runbook should be used?",
  "Have similar incidents occurred before?",
  "What should we investigate next?",
];

export default function CopilotDrawer({
  isOpen,
  onClose,
  selectedIncident,
  onAskCopilot,
}) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([]);

  if (!isOpen) return null;

  const submitQuestion = async (text) => {
    const q = (text || question).trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setQuestion("");
    setLoading(true);
    try {
      const res = await onAskCopilot(q, selectedIncident?.id || null);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: res.answer,
          mode: res.mode,
          uncertainty: res.uncertainty,
          references: res.references || [],
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Copilot error: ${err.message}`,
          uncertainty: "error",
          references: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-y-0 right-0 z-50 w-full max-w-md bg-white border-l border-[#E2E8F0] shadow-2xl flex flex-col">
      <div className="h-16 px-5 border-b border-[#E2E8F0] flex items-center justify-between bg-[#F8FAFC]">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-[#172554]">AI Incident Copilot</h3>
            <p className="text-[11px] text-[#64748B]">
              {selectedIncident
                ? `Grounded in ${selectedIncident.code}`
                : "Grounded in live cluster telemetry"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI Copilot"
          className="p-1.5 rounded-lg text-[#64748B] hover:text-[#172554] hover:bg-[#E2E8F0]/50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Quick Prompt Chips */}
      <div className="p-3 border-b border-[#E2E8F0] bg-white flex flex-wrap gap-1.5">
        {QUICK_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => submitQuestion(q)}
            className="text-[11px] px-2.5 py-1 rounded-full bg-[#F5F8FF] hover:bg-[#EFF6FF] text-[#172554] border border-[#E2E8F0] hover:border-[#BFDBFE] transition-colors"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F5F8FF]">
        {messages.length === 0 ? (
          <div className="enterprise-card p-4 text-xs text-[#64748B] space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-[#172554]">
              <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
              Context-Aware SRE Investigation Assistant
            </div>
            <p>
              Ask about probable root causes, confirmed evidence, affected services, recommended runbooks, or historical memory matches. Responses never fabricate telemetry.
            </p>
          </div>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              className={`p-3 rounded-xl text-xs leading-relaxed ${
                m.role === "user"
                  ? "bg-[#2563EB] text-white ml-8"
                  : "enterprise-card text-[#1E293B] mr-4 space-y-2"
              }`}
            >
              <div className="whitespace-pre-wrap">{m.text}</div>
              {m.role === "assistant" && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#E2E8F0] text-[10px] font-mono text-[#64748B]">
                  {m.mode && <span>{m.mode}</span>}
                  {m.uncertainty && (
                    <span className="px-1.5 py-0.5 rounded bg-[#F8FAFC] border border-[#E2E8F0]">
                      uncertainty: {m.uncertainty}
                    </span>
                  )}
                  {(m.references || []).map((ref) => (
                    <span
                      key={ref}
                      className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]"
                    >
                      {ref}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(question);
        }}
        className="p-3 border-t border-[#E2E8F0] bg-white flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about incident root cause, evidence, runbook..."
          className="enterprise-input flex-1 text-xs px-3 py-2"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          Ask
        </button>
      </form>
    </div>
  );
}
