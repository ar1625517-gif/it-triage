import React, { useState } from "react";
import {
  Activity,
  Code2,
  Eye,
  LogIn,
  Shield,
  ShieldAlert,
  User,
} from "lucide-react";
import { api } from "../api/client";

const COMPANY_ROLES = [
  {
    role: "user",
    label: "User / Customer",
    defaultUser: "alice-customer",
    summary: "Report issues and view plain status updates.",
    icon: User,
  },
  {
    role: "developer",
    label: "Software Developer",
    defaultUser: "dev-payments",
    summary: "Receive technical alerts & logs for assigned services.",
    icon: Code2,
  },
  {
    role: "sre",
    label: "SRE / DevOps Engineer",
    defaultUser: "local-sre",
    summary: "Manage incidents, RCA explorer & runbooks across fleet.",
    icon: Activity,
  },
  {
    role: "admin",
    label: "Admin / Engineering Lead",
    defaultUser: "admin-lead",
    summary: "Approve high-risk remediations & view critical alerts.",
    icon: ShieldAlert,
  },
  {
    role: "viewer",
    label: "Viewer / Stakeholder",
    defaultUser: "viewer-guest",
    summary: "Read-only operational overview for stakeholders.",
    icon: Eye,
  },
];

export default function LoginPage({ onLoginSuccess }) {
  const [selectedRole, setSelectedRole] = useState("sre");
  const [username, setUsername] = useState("local-sre");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSelectRole = (item) => {
    setSelectedRole(item.role);
    setUsername(item.defaultUser);
    setError("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!username.trim()) {
      setError("Please enter a username.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await api.loginOperator({
        username: username.trim(),
        role: selectedRole,
        password,
      });
      window.sessionStorage?.setItem("it_triage_token", res.token);
      window.sessionStorage?.setItem("it_triage_logged_in", "true");
      onLoginSuccess(res);
    } catch (err) {
      setError(err.message || "Sign in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-white border border-[#E2E8F0] rounded-2xl shadow-sm p-6 sm:p-8 space-y-6">
        {/* Brand Header */}
        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#172554] flex items-center justify-center shadow-xs">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold text-[#142B4A]">IT Triage</h1>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] border border-[#BFDBFE]">
                  HYPERION 2026
                </span>
              </div>
              <p className="text-xs text-[#64748B]">
                Autonomous Incident Triage &amp; Runbook Execution Platform
              </p>
            </div>
          </div>
        </div>

        {/* Simple Role Selector */}
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#64748B] mb-2.5">
              1. Select Your Role
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {COMPANY_ROLES.map((item) => {
                const Icon = item.icon;
                const active = selectedRole === item.role;
                return (
                  <button
                    key={item.role}
                    type="button"
                    onClick={() => handleSelectRole(item)}
                    className={`text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                      active
                        ? "bg-[#EFF6FF] border-[#2563EB] ring-1 ring-[#2563EB]"
                        : "bg-[#F8FAFC] border-[#E2E8F0] hover:bg-white hover:border-[#CBD5E1]"
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        active ? "bg-[#2563EB] text-white" : "bg-white text-[#64748B] border border-[#E2E8F0]"
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#142B4A]">{item.label}</div>
                      <div className="text-[11px] text-[#64748B] mt-0.5 leading-snug">
                        {item.summary}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="login-username" className="block text-xs font-semibold text-[#142B4A] mb-1">
                2. Username
              </label>
              <input
                id="login-username"
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="enterprise-input w-full px-3 py-2 text-xs"
                placeholder="Enter username"
              />
              {selectedRole === "developer" && (
                <div className="flex items-center gap-1.5 mt-1.5 text-[10px]">
                  <span className="text-[#64748B]">Teams:</span>
                  <button
                    type="button"
                    onClick={() => setUsername("dev-payments")}
                    className="px-1.5 py-0.5 rounded bg-[#F1F5F9] hover:bg-[#EFF6FF] text-[#142B4A] font-mono"
                  >
                    dev-payments
                  </button>
                  <button
                    type="button"
                    onClick={() => setUsername("dev-platform")}
                    className="px-1.5 py-0.5 rounded bg-[#F1F5F9] hover:bg-[#EFF6FF] text-[#142B4A] font-mono"
                  >
                    dev-platform
                  </button>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="login-passcode" className="block text-xs font-semibold text-[#142B4A] mb-1">
                Passcode (Optional in local mode)
              </label>
              <input
                id="login-passcode"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="enterprise-input w-full px-3 py-2 text-xs"
                placeholder="Optional passcode"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#DC2626]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs disabled:opacity-50 transition-colors"
          >
            <LogIn className="w-4 h-4" />
            {loading ? "Signing In..." : `Sign In as ${username} (${selectedRole.toUpperCase()})`}
          </button>
        </form>
      </div>
    </div>
  );
}
