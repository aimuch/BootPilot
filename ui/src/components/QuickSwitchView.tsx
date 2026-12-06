import {
  CheckCircle2,
  Cpu,
  HardDrive,
  Monitor,
  Power,
  RotateCcw,
  Star,
  Terminal,
  XCircle,
} from "lucide-react";
import type { BootEntry, BootState } from "../types";

interface QuickSwitchViewProps {
  state: BootState;
  busy: boolean;
  onRequestRebootTo: (entry: BootEntry) => void;
  onSetBootNextOnly: (entry: BootEntry) => void;
  onClearBootNext: () => void;
  onSetDefault: (entry: BootEntry) => void;
  onRequestRebootFirmware: () => void;
}

export function QuickSwitchView({
  state,
  busy,
  onRequestRebootTo,
  onSetBootNextOnly,
  onClearBootNext,
  onSetDefault,
  onRequestRebootFirmware,
}: QuickSwitchViewProps) {
  const defaultId = state.boot_order[0] ?? null;
  const currentEntry = state.entries.find((e) => e.id === state.boot_current);
  const defaultEntry = state.entries.find((e) => e.id === defaultId);
  const nextEntry = state.entries.find((e) => e.id === state.boot_next);

  const osEntries = state.entries.filter(
    (e) =>
      e.os_kind === "windows" ||
      e.os_kind === "ubuntu" ||
      e.os_kind === "linux" ||
      e.os_kind === "refind"
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-100">快速切换系统</h1>
        <p className="mt-1 text-sm text-slate-400">
          通过主板 UEFI NVRAM 的 <code className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">BootNext</code>{" "}
          直接切换，不依赖 GRUB 菜单，任意系统删除后另一方仍可独立启动。
        </p>
      </div>

      {/* Top status summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs font-medium text-slate-400">当前运行系统 (BootCurrent)</div>
          <div className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-100">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <span>{currentEntry ? `${currentEntry.label}` : "未知"}</span>
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">
            {state.boot_current ? `Boot${state.boot_current}` : "-"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="text-xs font-medium text-slate-400">默认启动系统 (BootOrder[0])</div>
          <div className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-100">
            <Star className="h-4 w-4 text-amber-400" />
            <span>{defaultEntry ? `${defaultEntry.label}` : "未设置"}</span>
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">
            {defaultId ? `Boot${defaultId}` : "-"}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>下次一次性启动 (BootNext)</span>
            {state.boot_next && (
              <button
                type="button"
                disabled={busy}
                onClick={onClearBootNext}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-0.5 text-[11px] text-rose-300 transition hover:bg-slate-700"
              >
                <XCircle className="h-3 w-3" />
                清除
              </button>
            )}
          </div>
          <div className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-100">
            <RotateCcw className={`h-4 w-4 ${state.boot_next ? "text-sky-400" : "text-slate-600"}`} />
            <span>
              {nextEntry
                ? `${nextEntry.label} (Boot${nextEntry.id})`
                : "正常按默认顺序启动"}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {state.boot_next ? "生效一次后自动恢复默认系统" : "未设置 BootNext"}
          </div>
        </div>
      </div>

      {/* OS Switch Cards */}
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">
          检测到的操作系统 ({osEntries.length})
        </h2>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {osEntries.map((entry) => {
            const isCurrent = state.boot_current === entry.id;
            const isDefault = defaultId === entry.id;
            const isNext = state.boot_next === entry.id;
            const isWin = entry.os_kind === "windows";
            const accent = isWin
              ? "from-sky-500/20 to-blue-600/10 border-sky-500/30"
              : "from-orange-500/20 to-amber-600/10 border-orange-500/30";

            return (
              <div
                key={entry.id}
                className={`rounded-2xl border bg-gradient-to-br p-5 ${accent}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl ${
                        isWin ? "bg-sky-500/20 text-sky-300" : "bg-orange-500/20 text-orange-300"
                      }`}
                    >
                      {isWin ? <Monitor className="h-6 w-6" /> : <Terminal className="h-6 w-6" />}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-slate-100">{entry.label}</span>
                        <span className="rounded-md bg-slate-900/80 px-2 py-0.5 font-mono text-xs text-slate-300">
                          Boot{entry.id}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                        {isCurrent && (
                          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
                            当前运行
                          </span>
                        )}
                        {isDefault && (
                          <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-amber-300">
                            默认启动
                          </span>
                        )}
                        {isNext && (
                          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-sky-300">
                            已预约下次启动
                          </span>
                        )}
                        {!entry.active && (
                          <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-rose-300">
                            已禁用
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-1 rounded-xl bg-slate-950/50 p-3 font-mono text-xs text-slate-400">
                  <div className="flex items-center gap-2 truncate">
                    <HardDrive className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    <span className="truncate">PARTUUID: {entry.partition_uuid ?? "未知"}</span>
                  </div>
                  <div className="truncate text-slate-300">{entry.efi_path ?? "-"}</div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy || !entry.active}
                    onClick={() => onRequestRebootTo(entry)}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Power className="h-4 w-4" />
                    立即重启并进入
                  </button>
                  <button
                    type="button"
                    disabled={busy || !entry.active}
                    onClick={() => onSetBootNextOnly(entry)}
                    className="rounded-xl border border-slate-700 bg-slate-900/80 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    仅设下次启动
                  </button>
                  {!isDefault && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onSetDefault(entry)}
                      className="rounded-xl border border-slate-700 bg-slate-900/80 px-3.5 py-2.5 text-xs font-medium text-amber-300 transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      设为默认
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Firmware BIOS card */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
            <Cpu className="h-6 w-6" />
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-100">重启进入主板 UEFI / BIOS 设置</div>
            <div className="mt-0.5 text-xs text-slate-400">
              {state.firmware_reboot_supported
                ? "主板已支持 OsIndications 跳转，无需开机狂按 Del / F2"
                : "当前固件未声明 OsIndications 支持（可尝试触发或开机按 F2/Del）"}
            </div>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onRequestRebootFirmware}
          className="shrink-0 rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 py-2.5 text-sm font-semibold text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-50"
        >
          重启进 BIOS
        </button>
      </div>
    </div>
  );
}
