import { useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  HardDrive,
  Power,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Star,
  XCircle,
} from "lucide-react";
import type { BootEntry, BootState } from "../types";
import { OsGlyph, osTheme } from "./OsIcon";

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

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

  const copyUuid = async (id: string, uuid: string) => {
    try {
      await navigator.clipboard.writeText(uuid);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div className="bp-animate-in space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/20 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
            <Sparkles className="h-3 w-3" />
            <span>UEFI NVRAM 直连切换</span>
          </div>
          <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-white">快速切换系统</h1>
          <p className="mt-1 text-sm text-slate-400">
            直接读写主板 <code className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs text-sky-300">BootNext</code>{" "}
            与 <code className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs text-sky-300">BootOrder</code>，双系统完全物理隔离、互不寄生。
          </p>
        </div>

        {state.timeout_seconds !== null && (
          <div className="bp-card-subtle flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs text-slate-400">
            <span>固件超时</span>
            <span className="font-mono font-semibold text-slate-100 tabular-nums">
              {state.timeout_seconds}s
            </span>
          </div>
        )}
      </div>

      {/* Top Firmware Telemetry Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* BootCurrent */}
        <div className="bp-card relative overflow-hidden rounded-2xl p-4.5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-emerald-500/10 blur-2xl" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              当前运行 · BootCurrent
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3 truncate text-base font-bold text-white">
            {currentEntry ? currentEntry.label : "未知系统"}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-400">
            <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-emerald-300 tabular-nums">
              {state.boot_current ? `Boot${state.boot_current}` : "--"}
            </span>
            <span className="truncate text-[11px] text-slate-500">本次开机启动源</span>
          </div>
        </div>

        {/* BootOrder[0] */}
        <div className="bp-card relative overflow-hidden rounded-2xl p-4.5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-amber-500/10 blur-2xl" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              默认首选项 · BootOrder[0]
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/25">
              <Star className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3 truncate text-base font-bold text-white">
            {defaultEntry ? defaultEntry.label : "未设置"}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-400">
            <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-amber-300 tabular-nums">
              {defaultId ? `Boot${defaultId}` : "--"}
            </span>
            <span className="truncate text-[11px] text-slate-500">常规开机默认进入</span>
          </div>
        </div>

        {/* BootNext */}
        <div
          className={`bp-card relative overflow-hidden rounded-2xl p-4.5 transition ${
            state.boot_next ? "!border-sky-400/35 ring-1 ring-sky-400/20" : ""
          }`}
        >
          <div
            className={`pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl ${
              state.boot_next ? "bg-sky-500/20" : "bg-slate-500/5"
            }`}
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              下次预约 · BootNext
            </span>
            {state.boot_next ? (
              <button
                type="button"
                disabled={busy}
                onClick={onClearBootNext}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/25 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
              >
                <XCircle className="h-3 w-3" />
                取消预约
              </button>
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/[0.04] text-slate-500 ring-1 ring-white/[0.07]">
                <RotateCcw className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
          <div className="mt-3 truncate text-base font-bold text-white">
            {nextEntry ? nextEntry.label : "按默认顺序启动"}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-400">
            {nextEntry ? (
              <>
                <span className="rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 tabular-nums">
                  Boot{nextEntry.id}
                </span>
                <span className="truncate text-[11px] text-sky-200/80">生效一次后自动恢复默认</span>
              </>
            ) : (
              <span className="text-[11px] text-slate-500">当前无一次性跳转预约</span>
            )}
          </div>
        </div>
      </div>

      {/* OS Hero Cards */}
      <div>
        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
            检测到的操作系统 ({osEntries.length})
          </h2>
          <span className="text-[11px] text-slate-500">
            所有切换均写入主板芯片 NVRAM
          </span>
        </div>

        {osEntries.length === 0 ? (
          <div className="bp-card rounded-2xl p-8 text-center text-sm text-slate-400">
            暂未识别到操作系统启动项，请前往「启动项管理」查看全部 UEFI 条目。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {osEntries.map((entry) => {
              const isCurrent = state.boot_current === entry.id;
              const isDefault = defaultId === entry.id;
              const isNext = state.boot_next === entry.id;
              const theme = osTheme(entry.os_kind);

              return (
                <div
                  key={entry.id}
                  className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl border bg-gradient-to-br p-5.5 shadow-[0_14px_38px_-16px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.06)] transition-all duration-200 hover:-translate-y-0.5 ${theme.cardGlow}`}
                >
                  {/* Top subtle color edge */}
                  <div
                    className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${theme.topStripe}`}
                  />

                  <div>
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div
                          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${theme.iconWrap}`}
                        >
                          <OsGlyph kind={entry.os_kind} className="h-6 w-6" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate text-[17px] font-bold tracking-tight text-white">
                            {entry.label}
                          </h3>
                          <div className="mt-1.5 flex min-h-[22px] flex-wrap items-center gap-1.5 text-[11px] font-medium">
                            <span className="rounded-md border border-white/10 bg-black/35 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300 tabular-nums">
                              Boot{entry.id}
                            </span>
                            {isCurrent && (
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-emerald-300 ring-1 ring-emerald-400/25">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                当前运行
                              </span>
                            )}
                            {isDefault && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-amber-200 ring-1 ring-amber-400/25">
                                <Star className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
                                默认启动
                              </span>
                            )}
                            {isNext && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2.5 py-0.5 text-sky-200 ring-1 ring-sky-400/30">
                                <RotateCcw className="h-2.5 w-2.5" />
                                已预约下次
                              </span>
                            )}
                            {!entry.active && (
                              <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-rose-300 ring-1 ring-rose-400/25">
                                已禁用
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {entry.health === "healthy" && (
                        <span
                          title={entry.health_detail ?? "EFI 分区与引导文件校验通过"}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 ring-1 ring-emerald-400/20"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>

                    {/* Hardware Path Inset */}
                    <div className="bp-inset mt-4 space-y-1.5 rounded-xl px-3.5 py-3 font-mono text-[11px]">
                      <div className="flex items-center justify-between gap-2 text-slate-400">
                        <div className="flex min-w-0 items-center gap-2">
                          <HardDrive className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          <span className="truncate">
                            ESP: {entry.partition_uuid ?? "未读取到 PARTUUID"}
                          </span>
                        </div>
                        {entry.partition_uuid && (
                          <button
                            type="button"
                            onClick={() => void copyUuid(entry.id, entry.partition_uuid!)}
                            title="复制 PARTUUID"
                            className="shrink-0 rounded-md p-1 text-slate-500 transition hover:bg-white/[0.06] hover:text-slate-200"
                          >
                            {copiedId === entry.id ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                      <div className="truncate pl-5.5 text-slate-200/90">
                        {entry.efi_path ?? entry.raw_device_path ?? "-"}
                      </div>
                    </div>
                  </div>

                  {/* Action Row */}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || !entry.active}
                      onClick={() => onRequestRebootTo(entry)}
                      className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                        isCurrent
                          ? "border border-white/12 bg-white/[0.07] text-slate-100 hover:bg-white/[0.12]"
                          : theme.primaryBtn
                      }`}
                    >
                      <Power className="h-4 w-4" />
                      <span>{isCurrent ? "重启当前系统" : "立即重启并进入"}</span>
                    </button>

                    <button
                      type="button"
                      disabled={busy || !entry.active}
                      onClick={() => onSetBootNextOnly(entry)}
                      className="rounded-xl border border-white/[0.09] bg-black/25 px-3 py-2.5 text-xs font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/[0.07] disabled:opacity-45"
                    >
                      仅设下次
                    </button>

                    {!isDefault && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onSetDefault(entry)}
                        className="rounded-xl border border-amber-400/20 bg-amber-500/[0.08] px-3 py-2.5 text-xs font-medium text-amber-200 transition hover:border-amber-400/35 hover:bg-amber-500/15 disabled:opacity-45"
                      >
                        设为默认
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Motherboard UEFI / BIOS Quick Entry Card */}
      <div className="bp-card relative overflow-hidden rounded-2xl p-5">
        <div className="pointer-events-none absolute -right-12 top-1/2 h-36 w-36 -translate-y-1/2 rounded-full bg-violet-500/15 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/25 to-fuchsia-500/15 text-violet-300 ring-1 ring-violet-400/30 shadow-lg shadow-violet-500/10">
              <Cpu className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-semibold text-white">
                  重启进入主板 UEFI / BIOS 设置
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ring-1 ${
                    state.firmware_reboot_supported
                      ? "bg-violet-500/15 text-violet-200 ring-violet-400/30"
                      : "bg-slate-700/40 text-slate-300 ring-white/10"
                  }`}
                >
                  {state.firmware_reboot_supported ? "OsIndications 就绪" : "兼容触发"}
                </span>
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {state.firmware_reboot_supported
                  ? "固件支持直接跳转 BIOS 设置界面，告别开机狂按 Del / F2"
                  : "主板未显式声明 OsIndications 位，仍可尝试调用系统固件重启接口"}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onRequestRebootFirmware}
            className="shrink-0 rounded-xl border border-violet-400/30 bg-violet-500/15 px-4.5 py-2.5 text-[13px] font-semibold text-violet-100 shadow-lg shadow-violet-500/10 transition hover:border-violet-400/50 hover:bg-violet-500/25 disabled:opacity-45"
          >
            重启进 BIOS
          </button>
        </div>
      </div>
    </div>
  );
}
