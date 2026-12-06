import { useState } from "react";
import {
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
    await navigator.clipboard.writeText(report.privilege.setup_hint);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100">双系统体检与防踩坑优化</h1>
        <p className="mt-1 text-sm text-slate-400">
          自动排查 EFI 分区失效条目、GRUB 独立直进、硬件时钟冲突与 Windows 快速启动锁盘风险。
        </p>
      </div>

      {/* Diagnostic summary */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-semibold text-slate-100">EFI 健康检查汇总</div>
          <div className="flex gap-3 text-xs">
            <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-emerald-300">
              健康: {report.healthy_count}
            </span>
            <span className="rounded-lg bg-rose-500/15 px-2.5 py-1 text-rose-300">
              失效分区: {report.orphaned_count}
            </span>
            <span className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-amber-300">
              缺失 EFI: {report.missing_efi_count}
            </span>
          </div>
        </div>
        {report.issues.length === 0 ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>未发现双系统配置异常。</span>
          </div>
        ) : (
          <ul className="mt-3 space-y-1.5 text-sm text-amber-200">
            {report.issues.map((issue, idx) => (
              <li key={idx} className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs">
                • {issue}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* GRUB Pure Single-OS Switch */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Terminal className="mt-0.5 h-5 w-5 text-orange-400" />
            <div>
              <div className="text-sm font-semibold text-slate-100">
                Ubuntu GRUB 纯净单系统模式（推荐开启）
              </div>
              <div className="mt-1 text-xs text-slate-400">{report.grub.detail}</div>
            </div>
          </div>

          {report.grub.available && (
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={busy || report.grub.mode === "pure_single_os"}
                onClick={() => onSetGrubMode(true)}
                className="rounded-xl bg-orange-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-orange-500 disabled:opacity-40"
              >
                开启 0 秒纯净直进
              </button>
              <button
                type="button"
                disabled={busy || report.grub.mode === "dual_boot_menu"}
                onClick={() => onSetGrubMode(false)}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
              >
                恢复 GRUB 双系统菜单
              </button>
            </div>
          )}
        </div>
      </div>

      {/* RTC Clock Sync */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 text-sky-400" />
            <div>
              <div className="text-sm font-semibold text-slate-100">
                硬件 RTC 时钟同步（解决切换后时间差 8 小时）
              </div>
              <div className="mt-1 text-xs text-slate-400">{report.rtc.detail}</div>
            </div>
          </div>

          {report.rtc.supported && (
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={busy || report.rtc.mode === "utc"}
                onClick={() => onSetRtcMode("utc")}
                className="rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-40"
              >
                设为 UTC（推荐）
              </button>
              <button
                type="button"
                disabled={busy || report.rtc.mode === "local_time"}
                onClick={() => onSetRtcMode("local_time")}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
              >
                设为 LocalTime
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Windows Fast Startup */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Zap className="mt-0.5 h-5 w-5 text-amber-400" />
            <div>
              <div className="text-sm font-semibold text-slate-100">
                Windows 快速启动 (Fast Startup)
              </div>
              <div className="mt-1 text-xs text-slate-400">{report.fast_startup.detail}</div>
            </div>
          </div>

          {report.fast_startup.supported && (
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                disabled={busy || report.fast_startup.enabled === false}
                onClick={() => onSetFastStartup(false)}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-40"
              >
                关闭（保护共享 NTFS）
              </button>
              <button
                type="button"
                disabled={busy || report.fast_startup.enabled === true}
                onClick={() => onSetFastStartup(true)}
                className="rounded-xl border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-40"
              >
                开启
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Privileges / Sudoers helper */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 text-emerald-400" />
            <div>
              <div className="text-sm font-semibold text-slate-100">权限与免密配置</div>
              <div className="mt-1 text-xs text-slate-400">{report.privilege.detail}</div>
            </div>
          </div>
          {report.privilege.setup_hint && (
            <button
              type="button"
              onClick={copyHint}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? "已复制" : "复制命令"}
            </button>
          )}
        </div>

        {report.privilege.setup_hint && (
          <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-sky-300">
            {report.privilege.setup_hint}
          </pre>
        )}
      </div>
    </div>
  );
}
