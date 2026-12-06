import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import type { Dictionary } from "../i18n";
import type { DiagnosticReport, RtcMode } from "../types";

interface SystemToolsViewProps {
  t: Dictionary;
  report: DiagnosticReport;
  busy: boolean;
  onSetGrubMode: (pureSingleOs: boolean) => void;
  onSetRtcMode: (mode: RtcMode) => void;
  onSetFastStartup: (enabled: boolean) => void;
}

export function SystemToolsView({
  t,
  report,
  busy,
  onSetGrubMode,
  onSetRtcMode,
  onSetFastStartup,
}: SystemToolsViewProps) {
  const [copied, setCopied] = useState(false);

  const copyHint = async () => {
    if (!report.privilege.setup_hint) return;
    try {
      await navigator.clipboard.writeText(report.privilege.setup_hint);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const allHealthy = report.issues.length === 0;

  return (
    <div className="bp-animate-in space-y-6">
      <div>
        <h1 className="bp-text text-2xl font-bold tracking-tight">{t.toolsTitle}</h1>
        <p className="bp-text-muted mt-1 text-sm">{t.toolsDesc}</p>
      </div>

      {/* Diagnostic Hero Summary */}
      <div className="bp-card relative overflow-hidden rounded-2xl p-5">
        <div
          className={`pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full blur-3xl ${
            allHealthy ? "bg-emerald-500/15" : "bg-amber-500/15"
          }`}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                allHealthy ? "bp-badge-emerald" : "bp-badge-amber"
              }`}
            >
              {allHealthy ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="bp-text text-base font-bold">
                {allHealthy
                  ? t.diagAllPass
                  : `${t.diagFoundIssuesPrefix} ${report.issues.length} ${t.diagFoundIssuesSuffix}`}
              </div>
              <div className="bp-text-muted mt-0.5 text-xs">
                {allHealthy ? t.diagPassDesc : t.diagIssuesDesc}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <div className="bp-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="bp-text-muted">{t.statHealthy}</span>
              <span className="font-mono font-bold text-emerald-500 tabular-nums">
                {report.healthy_count}
              </span>
            </div>
            <div className="bp-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              <span className="bp-text-muted">{t.statOrphaned}</span>
              <span className="font-mono font-bold text-rose-500 tabular-nums">
                {report.orphaned_count}
              </span>
            </div>
            <div className="bp-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              <span className="bp-text-muted">{t.statMissingEfi}</span>
              <span className="font-mono font-bold text-amber-500 tabular-nums">
                {report.missing_efi_count}
              </span>
            </div>
          </div>
        </div>

        {report.issues.length > 0 && (
          <ul className="mt-4 space-y-2">
            {report.issues.map((issue, idx) => (
              <li
                key={idx}
                className="bp-badge-amber flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-xs"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{issue}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Optimization Cards */}
      <div className="space-y-3.5">
        {/* GRUB Pure Single-OS Switch */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3.5">
              <div className="bp-os-icon-ubuntu flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <Terminal className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bp-text text-sm font-semibold">{t.grubTitle}</span>
                  {report.grub.available ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        report.grub.mode === "pure_single_os"
                          ? "bp-badge-emerald"
                          : "bp-badge-amber"
                      }`}
                    >
                      {report.grub.mode === "pure_single_os" ? t.grubOptimized : t.grubPending}
                    </span>
                  ) : (
                    <span className="bp-badge-neutral rounded-full px-2 py-0.5 text-[10px]">
                      {t.grubUbuntuOnly}
                    </span>
                  )}
                </div>
                <div className="bp-text-muted mt-1 text-xs leading-relaxed">
                  {report.grub.detail}
                </div>
              </div>
            </div>

            {report.grub.available && (
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={busy || report.grub.mode === "pure_single_os"}
                  onClick={() => onSetGrubMode(true)}
                  className={
                    report.grub.mode === "pure_single_os"
                      ? "bp-badge-emerald inline-flex cursor-default items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                      : "rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-orange-500/20 transition hover:from-orange-400 hover:to-amber-500 disabled:opacity-45"
                  }
                >
                  {report.grub.mode === "pure_single_os" && <Check className="h-3.5 w-3.5" />}
                  {report.grub.mode === "pure_single_os" ? t.btnGrubActive : t.btnGrubEnable}
                </button>
                <button
                  type="button"
                  disabled={busy || report.grub.mode === "dual_boot_menu"}
                  onClick={() => onSetGrubMode(false)}
                  className="bp-btn-ghost rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-40"
                >
                  {t.btnGrubMenu}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* RTC Clock Sync */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3.5">
              <div className="bp-accent-pill flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bp-text text-sm font-semibold">{t.rtcTitle}</span>
                  {report.rtc.supported && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        report.rtc.mode === "utc" ? "bp-badge-emerald" : "bp-badge-amber"
                      }`}
                    >
                      {report.rtc.mode === "utc" ? t.rtcUtcRecommended : "LocalTime"}
                    </span>
                  )}
                </div>
                <div className="bp-text-muted mt-1 text-xs leading-relaxed">
                  {report.rtc.detail}
                </div>
              </div>
            </div>

            {report.rtc.supported && (
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={busy || report.rtc.mode === "utc"}
                  onClick={() => onSetRtcMode("utc")}
                  className={
                    report.rtc.mode === "utc"
                      ? "bp-badge-emerald inline-flex cursor-default items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                      : "bp-accent-btn rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-45"
                  }
                >
                  {report.rtc.mode === "utc" && <Check className="h-3.5 w-3.5" />}
                  {report.rtc.mode === "utc" ? t.btnRtcIsUtc : t.btnRtcSetUtc}
                </button>
                <button
                  type="button"
                  disabled={busy || report.rtc.mode === "local_time"}
                  onClick={() => onSetRtcMode("local_time")}
                  className="bp-btn-ghost rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-40"
                >
                  {t.btnRtcSetLocal}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Windows Fast Startup */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3.5">
              <div className="bp-badge-amber flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bp-text text-sm font-semibold">{t.fastTitle}</span>
                  {report.fast_startup.supported ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        report.fast_startup.enabled === false
                          ? "bp-badge-emerald"
                          : "bp-badge-amber"
                      }`}
                    >
                      {report.fast_startup.enabled === false ? t.fastOffSafe : t.fastOnWarn}
                    </span>
                  ) : (
                    <span className="bp-badge-neutral rounded-full px-2 py-0.5 text-[10px]">
                      {t.fastWinOnly}
                    </span>
                  )}
                </div>
                <div className="bp-text-muted mt-1 text-xs leading-relaxed">
                  {report.fast_startup.detail}
                </div>
              </div>
            </div>

            {report.fast_startup.supported && (
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={busy || report.fast_startup.enabled === false}
                  onClick={() => onSetFastStartup(false)}
                  className={
                    report.fast_startup.enabled === false
                      ? "bp-badge-emerald inline-flex cursor-default items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
                      : "rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-teal-500 disabled:opacity-45"
                  }
                >
                  {report.fast_startup.enabled === false && <Check className="h-3.5 w-3.5" />}
                  {report.fast_startup.enabled === false ? t.btnFastIsOff : t.btnFastDisable}
                </button>
                <button
                  type="button"
                  disabled={busy || report.fast_startup.enabled === true}
                  onClick={() => onSetFastStartup(true)}
                  className="bp-btn-ghost rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-40"
                >
                  {t.btnFastEnable}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Privileges / Sudoers helper */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div className="bp-badge-emerald flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bp-text text-sm font-semibold">{t.privTitle}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      report.privilege.is_elevated || report.privilege.passwordless_configured
                        ? "bp-badge-emerald"
                        : "bp-badge-amber"
                    }`}
                  >
                    {report.privilege.is_elevated
                      ? t.privBadgeAdmin
                      : report.privilege.passwordless_configured
                        ? t.privBadgeNopass
                        : t.privBadgeOnDemand}
                  </span>
                </div>
                <div className="bp-text-muted mt-1 text-xs leading-relaxed">
                  {report.privilege.detail}
                </div>
              </div>
            </div>
            {report.privilege.setup_hint && (
              <button
                type="button"
                onClick={copyHint}
                className="bp-btn-ghost inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    <span className="text-emerald-500">{t.btnCopied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>{t.btnCopyConfig}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {report.privilege.setup_hint && (
            <pre className="bp-inset bp-accent-text mt-3.5 overflow-x-auto rounded-xl p-3.5 font-mono text-xs leading-relaxed">
              {report.privilege.setup_hint}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
