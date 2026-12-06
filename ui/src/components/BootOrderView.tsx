import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Plus,
  RotateCcw,
  Save,
  Star,
  Trash2,
} from "lucide-react";
import type { BootEntry, BootState, HealthStatus } from "../types";
import { OsGlyph, osTheme } from "./OsIcon";

interface BootOrderViewProps {
  state: BootState;
  busy: boolean;
  onSaveOrder: (ids: string[]) => void;
  onToggleActive: (entry: BootEntry) => void;
  onRequestDelete: (entry: BootEntry) => void;
  onSaveTimeout: (seconds: number) => void;
}

function healthBadge(health: HealthStatus) {
  switch (health) {
    case "healthy":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-400/20">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          健康
        </span>
      );
    case "orphaned_partition":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300 ring-1 ring-rose-400/25">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
          分区已缺失
        </span>
      );
    case "missing_efi_file":
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300 ring-1 ring-rose-400/25">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
          EFI 缺失
        </span>
      );
    case "hardware_device":
      return (
        <span className="rounded-full bg-white/[0.05] px-2 py-0.5 text-[11px] text-slate-400 ring-1 ring-white/[0.08]">
          硬件设备
        </span>
      );
    default:
      return (
        <span className="rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/20">
          未校验
        </span>
      );
  }
}

const TIMEOUT_PRESETS = [0, 1, 3, 5];

export function BootOrderView({
  state,
  busy,
  onSaveOrder,
  onToggleActive,
  onRequestDelete,
  onSaveTimeout,
}: BootOrderViewProps) {
  const [draftOrder, setDraftOrder] = useState<string[]>(state.boot_order);
  const [timeoutInput, setTimeoutInput] = useState<string>(
    state.timeout_seconds !== null ? String(state.timeout_seconds) : "1"
  );

  useEffect(() => {
    setDraftOrder(state.boot_order);
  }, [state.boot_order]);

  useEffect(() => {
    if (state.timeout_seconds !== null) {
      setTimeoutInput(String(state.timeout_seconds));
    }
  }, [state.timeout_seconds]);

  const orderDirty = JSON.stringify(draftOrder) !== JSON.stringify(state.boot_order);

  const orderedEntries: BootEntry[] = draftOrder
    .map((id) => state.entries.find((e) => e.id === id))
    .filter((e): e is BootEntry => Boolean(e));

  const unorderedEntries = state.entries.filter((e) => !draftOrder.includes(e.id));

  const move = (idx: number, delta: number) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= draftOrder.length) return;
    const copy = [...draftOrder];
    const [item] = copy.splice(idx, 1);
    copy.splice(nextIdx, 0, item);
    setDraftOrder(copy);
  };

  const makeDefault = (id: string) => {
    setDraftOrder([id, ...draftOrder.filter((x) => x !== id)]);
  };

  return (
    <div className="bp-animate-in space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">启动项与顺序</h1>
          <p className="mt-1 text-sm text-slate-400">
            调整主板 <code className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs text-sky-300">BootOrder</code>{" "}
            优先级、启停引导项，或清理失效的孤立条目。
          </p>
        </div>

        <div className="flex items-center gap-2">
          {orderDirty && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraftOrder(state.boot_order)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/[0.08] hover:text-white disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              撤销修改
            </button>
          )}
          <button
            type="button"
            disabled={busy || !orderDirty}
            onClick={() => onSaveOrder(draftOrder)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              orderDirty
                ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-lg shadow-sky-500/25 hover:from-sky-400 hover:to-blue-500"
                : "border border-white/[0.07] bg-white/[0.03] text-slate-500 cursor-not-allowed"
            }`}
          >
            <Save className="h-4 w-4" />
            <span>{orderDirty ? "保存启动顺序 *" : "顺序已同步"}</span>
          </button>
        </div>
      </div>

      {/* Ordered entries */}
      <div className="space-y-2.5">
        {orderedEntries.map((entry, index) => {
          const isCurrent = state.boot_current === entry.id;
          const theme = osTheme(entry.os_kind);
          return (
            <div
              key={entry.id}
              className={`bp-card group flex flex-col justify-between gap-3.5 rounded-2xl p-4 transition duration-150 hover:border-white/[0.14] sm:flex-row sm:items-center ${
                !entry.active ? "opacity-65" : ""
              }`}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3.5">
                {/* Order Number */}
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold tabular-nums ${
                    index === 0
                      ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30"
                      : "bg-white/[0.04] text-slate-400 ring-1 ring-white/[0.07]"
                  }`}
                >
                  {String(index + 1).padStart(2, "0")}
                </div>

                {/* OS Mini Icon */}
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${theme.iconWrap}`}
                >
                  <OsGlyph kind={entry.os_kind} className="h-4.5 w-4.5" />
                </div>

                {/* Metadata */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-white">
                      {entry.label}
                    </span>
                    <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-sky-300 tabular-nums">
                      Boot{entry.id}
                    </span>
                    {index === 0 && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-400/25">
                        默认首选项
                      </span>
                    )}
                    {isCurrent && (
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-400/25">
                        当前系统
                      </span>
                    )}
                    {healthBadge(entry.health)}
                  </div>
                  <div className="mt-1.5 truncate font-mono text-[11px] text-slate-400">
                    {entry.partition_uuid ? `PARTUUID=${entry.partition_uuid}  ` : ""}
                    <span className="text-slate-300/80">
                      {entry.efi_path ?? entry.raw_device_path ?? "-"}
                    </span>
                  </div>
                  {entry.health_detail && (
                    <div className="mt-1 text-[11px] text-slate-500">{entry.health_detail}</div>
                  )}
                </div>
              </div>

              {/* Action Controls */}
              <div className="flex shrink-0 items-center gap-1.5">
                <div className="flex items-center overflow-hidden rounded-xl border border-white/[0.08] bg-black/25">
                  <button
                    type="button"
                    disabled={busy || index === 0}
                    onClick={() => makeDefault(entry.id)}
                    title="置顶设为默认"
                    className="p-2 text-amber-300 transition hover:bg-white/[0.08] disabled:opacity-25"
                  >
                    <Star className="h-3.5 w-3.5" />
                  </button>
                  <div className="h-4 w-px bg-white/[0.07]" />
                  <button
                    type="button"
                    disabled={busy || index === 0}
                    onClick={() => move(index, -1)}
                    title="上移一位"
                    className="p-2 text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-25"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <div className="h-4 w-px bg-white/[0.07]" />
                  <button
                    type="button"
                    disabled={busy || index === orderedEntries.length - 1}
                    onClick={() => move(index, 1)}
                    title="下移一位"
                    className="p-2 text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-25"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onToggleActive(entry)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                    entry.active
                      ? "border-emerald-400/25 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20"
                      : "border-white/10 bg-white/[0.04] text-slate-400 hover:bg-white/[0.08] hover:text-slate-200"
                  }`}
                >
                  {entry.active ? "已启用" : "已禁用"}
                </button>

                <button
                  type="button"
                  disabled={busy || isCurrent}
                  onClick={() => onRequestDelete(entry)}
                  title={isCurrent ? "不可删除当前正在运行的系统条目" : "从主板删除启动项"}
                  className="rounded-xl border border-white/[0.08] bg-black/25 p-2 text-rose-400 transition hover:border-rose-400/30 hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-25"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Unordered entries */}
      {unorderedEntries.length > 0 && (
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            未在 BootOrder 中的条目 ({unorderedEntries.length})
          </h2>
          {unorderedEntries.map((entry) => (
            <div
              key={entry.id}
              className="bp-card-subtle flex items-center justify-between rounded-xl px-4 py-3 text-sm"
            >
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-xs text-slate-400">Boot{entry.id}</span>
                <span className="font-medium text-slate-200">{entry.label}</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDraftOrder([...draftOrder, entry.id])}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 transition hover:bg-sky-500/20"
              >
                <Plus className="h-3.5 w-3.5" />
                加入启动顺序
              </button>
            </div>
          ))}
        </div>
      )}

      {/* UEFI Timeout Card */}
      <div className="bp-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/25">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-white">主板 UEFI 固件超时时间 (Timeout)</div>
            <div className="mt-0.5 text-xs text-slate-400">
              固件自检后等待按键选择菜单的秒数，推荐 1 秒兼顾快速启动与按键窗口
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-white/[0.07] bg-black/30 p-1">
            {TIMEOUT_PRESETS.map((preset) => {
              const selected = Number.parseInt(timeoutInput, 10) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={busy}
                  onClick={() => setTimeoutInput(String(preset))}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-medium transition ${
                    selected
                      ? "bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/35"
                      : "text-slate-400 hover:bg-white/[0.05] hover:text-slate-200"
                  }`}
                >
                  {preset}s
                </button>
              );
            })}
          </div>

          <input
            type="number"
            min={0}
            max={60}
            value={timeoutInput}
            onChange={(e) => setTimeoutInput(e.target.value)}
            className="w-18 rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-center font-mono text-sm text-white tabular-nums focus:border-sky-400/60 focus:outline-none"
          />

          <button
            type="button"
            disabled={busy}
            onClick={() => onSaveTimeout(Math.max(0, Number.parseInt(timeoutInput, 10) || 0))}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5 text-emerald-300" />
            应用
          </button>
        </div>
      </div>
    </div>
  );
}
