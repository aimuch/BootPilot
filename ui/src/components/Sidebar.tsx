import {
  ArchiveRestore,
  ListOrdered,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { DiagnosticReport, NavTab } from "../types";
import { BootPilotLogo } from "./OsIcon";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  report: DiagnosticReport | null;
  loadError: string | null;
  loading: boolean;
  onRefresh: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; subtitle: string; icon: typeof Power }[] = [
  { id: "quick", label: "快速切换", subtitle: "一键重启与 BootNext", icon: Power },
  { id: "order", label: "启动项管理", subtitle: "BootOrder 与健康校验", icon: ListOrdered },
  { id: "tools", label: "双系统优化", subtitle: "GRUB / 时钟 / 权限", icon: Wrench },
  { id: "backup", label: "备份与恢复", subtitle: "NVRAM 导出与比对", icon: ArchiveRestore },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  report,
  loadError,
  loading,
  onRefresh,
}: SidebarProps) {
  const state = report?.state ?? null;
  const privilege = report?.privilege ?? null;
  const issueCount = report?.issues.length ?? 0;

  const hostBadge =
    state?.host_os === "windows"
      ? "Windows UEFI"
      : state?.host_os === "linux"
        ? "Ubuntu / Linux"
        : state?.is_mock
          ? "模拟预览模式"
          : loadError
            ? "等待授权"
            : "检测中";

  const statusDotClass = loadError
    ? "bg-rose-400"
    : state?.is_mock
      ? "bg-amber-400"
      : state
        ? "bg-emerald-400 bp-live-dot"
        : "bg-sky-400 animate-pulse";

  return (
    <aside className="relative flex w-68 shrink-0 flex-col border-r border-white/[0.06] bg-[#080c16]/90 p-4 backdrop-blur-xl">
      {/* Brand Header */}
      <div className="flex items-center gap-3 px-1.5 pt-1 pb-2">
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 via-blue-500 to-indigo-600 text-white shadow-lg shadow-sky-500/25 ring-1 ring-white/20">
          <BootPilotLogo className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-bold tracking-tight text-white">BootPilot</span>
            <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-400 ring-1 ring-white/[0.07]">
              v0.1.1
            </span>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-slate-400">
            主板 UEFI NVRAM 控制台
          </div>
        </div>
      </div>

      {/* Live status pill */}
      <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`} />
          <span className="truncate text-xs font-medium text-slate-200">{hostBadge}</span>
        </div>
        {state && (
          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
            {state.entries.length} 项
          </span>
        )}
      </div>

      {/* Primary Navigation */}
      <div className="mt-6 mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
        功能导航
      </div>
      <nav className="flex flex-1 flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const showBadge = item.id === "tools" && issueCount > 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-150 ${
                active
                  ? "bg-gradient-to-r from-sky-500/[0.16] via-sky-500/[0.08] to-transparent text-white ring-1 ring-sky-400/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
              }`}
            >
              {active && (
                <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-gradient-to-b from-sky-400 to-blue-500 shadow-[0_0_10px_rgba(56,189,248,0.8)]" />
              )}
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  active
                    ? "bg-sky-400/15 text-sky-300 ring-1 ring-sky-400/25"
                    : "bg-white/[0.03] text-slate-500 group-hover:bg-white/[0.06] group-hover:text-slate-300"
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold tracking-tight">{item.label}</span>
                  {showBadge && (
                    <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-amber-500/20 px-1.5 font-mono text-[10px] font-bold text-amber-300 ring-1 ring-amber-400/30">
                      {issueCount}
                    </span>
                  )}
                </div>
                <div
                  className={`truncate text-[11px] ${
                    active ? "text-slate-300/80" : "text-slate-500"
                  }`}
                >
                  {item.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Bottom Engine & Privilege Footer */}
      <div className="mt-4 space-y-2.5">
        <div className="bp-card-subtle rounded-xl p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400">固件后端</span>
            <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-slate-200">
              {state?.backend_name ?? (loadError ? "disconnected" : "connecting")}
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.05] pt-2.5">
            <span className="text-[11px] text-slate-400">权限状态</span>
            {privilege ? (
              privilege.is_elevated || privilege.passwordless_configured ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  {privilege.is_elevated ? "管理员已授权" : "免密已就绪"}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                  按需提权
                </span>
              )
            ) : loadError ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300">
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                需要权限
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">检测中...</span>
            )}
          </div>

          {state?.is_mock && (
            <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200 ring-1 ring-amber-400/20">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>安全模拟预览，不写入硬件</span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2 text-xs font-medium text-slate-300 transition hover:border-white/[0.14] hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin text-sky-400" : ""}`} />
          <span>{loading ? "正在读取 NVRAM..." : "刷新主板状态"}</span>
        </button>
      </div>
    </aside>
  );
}
