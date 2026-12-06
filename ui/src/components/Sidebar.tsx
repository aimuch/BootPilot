import {
  ArchiveRestore,
  Cpu,
  ListOrdered,
  Power,
  RefreshCw,
  Wrench,
} from "lucide-react";
import type { BootState, NavTab } from "../types";

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  state: BootState | null;
  loading: boolean;
  onRefresh: () => void;
}

const NAV_ITEMS: { id: NavTab; label: string; subtitle: string; icon: typeof Power }[] = [
  { id: "quick", label: "快速切换", subtitle: "一键重启 / BootNext", icon: Power },
  { id: "order", label: "启动项与顺序", subtitle: "BootOrder / 删改校验", icon: ListOrdered },
  { id: "tools", label: "双系统优化", subtitle: "GRUB / 时钟 / 权限", icon: Wrench },
  { id: "backup", label: "备份与恢复", subtitle: "NVRAM 导出与比对", icon: ArchiveRestore },
];

export function Sidebar({ activeTab, onSelectTab, state, loading, onRefresh }: SidebarProps) {
  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800/80 bg-slate-900/70 p-4">
      <div className="flex items-center justify-between px-2 py-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-orange-400 text-slate-950 shadow-lg shadow-sky-500/20">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-wide text-slate-100">BootPilot</div>
            <div className="text-[11px] text-slate-400">主板 UEFI 启动管家</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          title="刷新主板状态"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin text-sky-400" : ""}`} />
        </button>
      </div>

      <nav className="mt-6 flex flex-1 flex-col gap-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                active
                  ? "bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30"
                  : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? "text-sky-400" : "text-slate-500"}`} />
              <div>
                <div className="text-sm font-medium">{item.label}</div>
                <div className="text-[11px] text-slate-500">{item.subtitle}</div>
              </div>
            </button>
          );
        })}
      </nav>

      <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
        <div className="flex items-center justify-between text-slate-400">
          <span>后端引擎</span>
          <span className="font-mono text-slate-200">{state?.backend_name ?? "loading..."}</span>
        </div>
        {state?.is_mock && (
          <div className="mt-2 rounded-lg bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300">
            当前为模拟预览模式（不修改硬件）
          </div>
        )}
      </div>
    </aside>
  );
}
