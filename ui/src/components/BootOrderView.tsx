import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Save,
  Star,
  Trash2,
} from "lucide-react";
import type { BootEntry, BootState, HealthStatus } from "../types";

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
      return <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">健康</span>;
    case "orphaned_partition":
      return <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] text-rose-300">分区已缺失</span>;
    case "missing_efi_file":
      return <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] text-rose-300">EFI 文件缺失</span>;
    case "hardware_device":
      return <span className="rounded-full bg-slate-700/60 px-2 py-0.5 text-[11px] text-slate-300">硬件设备</span>;
    default:
      return <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-300">未校验</span>;
  }
}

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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-100">主板启动项与顺序 (BootOrder)</h1>
          <p className="mt-1 text-sm text-slate-400">
            调整主板启动顺序、启用/禁用条目，或清理已卸载系统留下的失效引导项。
          </p>
        </div>

        <button
          type="button"
          disabled={busy || !orderDirty}
          onClick={() => onSaveOrder(draftOrder)}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Save className="h-4 w-4" />
          保存启动顺序
        </button>
      </div>

      {/* Ordered entries */}
      <div className="space-y-2.5">
        {orderedEntries.map((entry, index) => {
          const isCurrent = state.boot_current === entry.id;
          return (
            <div
              key={entry.id}
              className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-800 text-xs font-bold text-slate-300">
                    {index + 1}
                  </span>
                  <span className="font-mono text-xs text-sky-400">Boot{entry.id}</span>
                  <span className="font-semibold text-slate-100">{entry.label}</span>
                  {index === 0 && (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">
                      默认首选项
                    </span>
                  )}
                  {isCurrent && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">
                      当前系统
                    </span>
                  )}
                  {healthBadge(entry.health)}
                </div>
                <div className="mt-1.5 truncate font-mono text-xs text-slate-400">
                  {entry.partition_uuid ? `PARTUUID=${entry.partition_uuid}  ` : ""}
                  {entry.efi_path ?? entry.raw_device_path ?? "-"}
                </div>
                {entry.health_detail && (
                  <div className="mt-1 text-xs text-slate-500">{entry.health_detail}</div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={busy || index === 0}
                  onClick={() => makeDefault(entry.id)}
                  title="移到第一位（设为默认）"
                  className="rounded-lg border border-slate-700 p-2 text-amber-300 transition hover:bg-slate-800 disabled:opacity-30"
                >
                  <Star className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={busy || index === 0}
                  onClick={() => move(index, -1)}
                  title="上移"
                  className="rounded-lg border border-slate-700 p-2 text-slate-300 transition hover:bg-slate-800 disabled:opacity-30"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={busy || index === orderedEntries.length - 1}
                  onClick={() => move(index, 1)}
                  title="下移"
                  className="rounded-lg border border-slate-700 p-2 text-slate-300 transition hover:bg-slate-800 disabled:opacity-30"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onToggleActive(entry)}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    entry.active
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                      : "border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {entry.active ? "已启用" : "已禁用"}
                </button>
                <button
                  type="button"
                  disabled={busy || isCurrent}
                  onClick={() => onRequestDelete(entry)}
                  title={isCurrent ? "不可删除当前正在运行的系统条目" : "删除启动项"}
                  className="rounded-lg border border-slate-700 p-2 text-rose-400 transition hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Unordered entries if any */}
      {unorderedEntries.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            未在 BootOrder 中的条目 ({unorderedEntries.length})
          </h2>
          {unorderedEntries.map((entry) => (
            <div
              key={entry.id}
              className="flex items-center justify-between rounded-xl border border-slate-800/70 bg-slate-900/40 px-4 py-3 text-sm"
            >
              <div>
                <span className="font-mono text-xs text-slate-400">Boot{entry.id}</span>{" "}
                <span className="font-medium text-slate-200">{entry.label}</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setDraftOrder([...draftOrder, entry.id])}
                className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-sky-300 hover:bg-slate-800"
              >
                加入启动顺序
              </button>
            </div>
          ))}
        </div>
      )}

      {/* UEFI Timeout */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex items-center gap-3">
          <Clock className="h-5 w-5 text-sky-400" />
          <div>
            <div className="text-sm font-semibold text-slate-100">主板 UEFI 固件超时时间 (Timeout)</div>
            <div className="text-xs text-slate-400">固件自检后等待按键选择菜单的秒数</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            max={60}
            value={timeoutInput}
            onChange={(e) => setTimeoutInput(e.target.value)}
            className="w-20 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
          />
          <span className="text-xs text-slate-400">秒</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSaveTimeout(Math.max(0, Number.parseInt(timeoutInput, 10) || 0))}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            <Check className="h-3.5 w-3.5 text-emerald-400" />
            应用
          </button>
        </div>
      </div>
    </div>
  );
}
