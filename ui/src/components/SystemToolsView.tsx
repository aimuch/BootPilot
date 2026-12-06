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
import type { DiagnosticReport, RtcMode } from "../types";

interface SystemToolsViewProps {
  report: DiagnosticReport;
  busy: boolean;
  onSetGrubMode: (pureSingleOs: boolean) => void;
  onSetRtcMode: (mode: RtcMode) => void;
  onSetFastStartup: (enabled: boolean) => void;
}

export function SystemToolsView({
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
        <h1 className="text-2xl font-bold tracking-tight text-white">双系统体检与防踩坑优化</h1>
        <p className="mt-1 text-sm text-slate-400">
          自动排查 EFI 分区失效条目、GRUB 独立直进、硬件时钟冲突与 Windows 快速启动锁盘风险。
        </p>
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
              className={`flex h-11 w-11 items-center justify-center rounded-xl ring-1 ${
                allHealthy
                  ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25"
                  : "bg-amber-500/15 text-amber-300 ring-amber-400/25"
              }`}
            >
              {allHealthy ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="text-base font-bold text-white">
                {allHealthy
                  ? "双系统体检全部通过"
                  : `发现 ${report.issues.length} 项可优化配置`}
              </div>
              <div className="mt-0.5 text-xs text-slate-400">
                {allHealthy
                  ? "EFI 启动项、时钟与电源配置均处于双系统最佳实践状态"
                  : "建议按下方提示逐项一键修复，避免跨系统锁盘或时钟错乱"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <div className="bp-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="text-slate-400">健康</span>
              <span className="font-mono font-bold text-emerald-300 tabular-nums">
                {report.healthy_count}
              </span>
            </div>
            <div className="bp-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-rose-400" />
              <span className="text-slate-400">失效分区</span>
              <span className="font-mono font-bold text-rose-300 tabular-nums">
                {report.orphaned_count}
              </span>
            </div>
            <div className="bp-inset flex items-center gap-2 rounded-xl px-3 py-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              <span className="text-slate-400">缺失 EFI</span>
              <span className="font-mono font-bold text-amber-300 tabular-nums">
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
                className="flex items-start gap-2.5 rounded-xl border border-amber-400/20 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-100"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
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
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/15 text-orange-300 ring-1 ring-orange-400/25">
                <Terminal className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">
                    Ubuntu GRUB 纯净单系统模式
                  </span>
                  {report.grub.available ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                        report.grub.mode === "pure_single_os"
                          ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25"
                          : "bg-amber-500/15 text-amber-200 ring-amber-400/25"
                      }`}
                    >
                      {report.grub.mode === "pure_single_os" ? "已优化 · 0秒直进" : "待优化"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-slate-400 ring-1 ring-white/10">
                      仅 Ubuntu 端管理
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs leading-relaxed text-slate-400">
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
                      ? "inline-flex cursor-default items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/12 px-3.5 py-2 text-xs font-medium text-emerald-300"
                      : "rounded-xl bg-gradient-to-r from-orange-500 to-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-orange-500/20 transition hover:from-orange-400 hover:to-amber-500 disabled:opacity-45"
                  }
                >
                  {report.grub.mode === "pure_single_os" && <Check className="h-3.5 w-3.5" />}
                  {report.grub.mode === "pure_single_os" ? "已启用纯净直进" : "开启 0 秒纯净直进"}
                </button>
                <button
                  type="button"
                  disabled={busy || report.grub.mode === "dual_boot_menu"}
                  onClick={() => onSetGrubMode(false)}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-40"
                >
                  恢复双系统菜单
                </button>
              </div>
            )}
          </div>
        </div>

        {/* RTC Clock Sync */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">
                    硬件 RTC 时钟同步（告别切换后时间差 8 小时）
                  </span>
                  {report.rtc.supported && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                        report.rtc.mode === "utc"
                          ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25"
                          : "bg-amber-500/15 text-amber-200 ring-amber-400/25"
                      }`}
                    >
                      {report.rtc.mode === "utc" ? "UTC · 推荐" : "LocalTime"}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs leading-relaxed text-slate-400">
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
                      ? "inline-flex cursor-default items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/12 px-3.5 py-2 text-xs font-medium text-emerald-300"
                      : "rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-sky-500/20 transition hover:from-sky-400 hover:to-blue-500 disabled:opacity-45"
                  }
                >
                  {report.rtc.mode === "utc" && <Check className="h-3.5 w-3.5" />}
                  {report.rtc.mode === "utc" ? "当前为 UTC" : "设为 UTC（推荐）"}
                </button>
                <button
                  type="button"
                  disabled={busy || report.rtc.mode === "local_time"}
                  onClick={() => onSetRtcMode("local_time")}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-40"
                >
                  设为 LocalTime
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Windows Fast Startup */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/25">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">
                    Windows 快速启动 (Fast Startup)
                  </span>
                  {report.fast_startup.supported ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                        report.fast_startup.enabled === false
                          ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25"
                          : "bg-amber-500/15 text-amber-200 ring-amber-400/25"
                      }`}
                    >
                      {report.fast_startup.enabled === false ? "已关闭 · 安全" : "已开启 · 建议关闭"}
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[10px] text-slate-400 ring-1 ring-white/10">
                      仅 Windows 端管理
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs leading-relaxed text-slate-400">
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
                      ? "inline-flex cursor-default items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/12 px-3.5 py-2 text-xs font-medium text-emerald-300"
                      : "rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-500/20 transition hover:from-emerald-400 hover:to-teal-500 disabled:opacity-45"
                  }
                >
                  {report.fast_startup.enabled === false && <Check className="h-3.5 w-3.5" />}
                  {report.fast_startup.enabled === false ? "已关闭（安全）" : "关闭（保护共享 NTFS）"}
                </button>
                <button
                  type="button"
                  disabled={busy || report.fast_startup.enabled === true}
                  onClick={() => onSetFastStartup(true)}
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-40"
                >
                  开启
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Privileges / Sudoers helper */}
        <div className="bp-card rounded-2xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-white">权限与免密配置</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                      report.privilege.is_elevated || report.privilege.passwordless_configured
                        ? "bg-emerald-500/15 text-emerald-300 ring-emerald-400/25"
                        : "bg-amber-500/15 text-amber-200 ring-amber-400/25"
                    }`}
                  >
                    {report.privilege.is_elevated
                      ? "已获管理员权限"
                      : report.privilege.passwordless_configured
                        ? "已配置免密"
                        : "按需提权"}
                  </span>
                </div>
                <div className="mt-1 text-xs leading-relaxed text-slate-400">
                  {report.privilege.detail}
                </div>
              </div>
            </div>
            {report.privilege.setup_hint && (
              <button
                type="button"
                onClick={copyHint}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>复制配置</span>
                  </>
                )}
              </button>
            )}
          </div>

          {report.privilege.setup_hint && (
            <pre className="bp-inset mt-3.5 overflow-x-auto rounded-xl p-3.5 font-mono text-xs leading-relaxed text-sky-300">
              {report.privilege.setup_hint}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
