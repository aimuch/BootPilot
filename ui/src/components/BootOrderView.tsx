import { useEffect, useReducer } from "react";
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
import type { Dictionary } from "../i18n";
import {
  bootOrderReducer,
  createInitialBootOrderState,
} from "../machines/bootOrderMachine";
import type { BootEntry, BootState, HealthStatus } from "../types";
import { OsGlyph, osTheme } from "./OsIcon";

interface BootOrderViewProps {
  t: Dictionary;
  state: BootState;
  busy: boolean;
  onSaveOrder: (ids: string[]) => void;
  onToggleActive: (entry: BootEntry) => void;
  onRequestDelete: (entry: BootEntry) => void;
  onSaveTimeout: (seconds: number) => void;
}

const TIMEOUT_PRESETS = [0, 1, 3, 5];

export function BootOrderView({
  t,
  state,
  busy,
  onSaveOrder,
  onToggleActive,
  onRequestDelete,
  onSaveTimeout,
}: BootOrderViewProps) {
  const [draft, dispatch] = useReducer(bootOrderReducer, undefined, () =>
    createInitialBootOrderState(state.boot_order, state.timeout_seconds)
  );

  // Sync backend refreshes without clobbering user's unsaved draft order or timeout edits
  useEffect(() => {
    dispatch({
      type: "BACKEND_SYNCED",
      order: state.boot_order,
      validEntryIds: state.entries.map((e) => e.id),
      timeoutSeconds: state.timeout_seconds,
    });
  }, [state.boot_order, state.entries, state.timeout_seconds]);

  // If an in-flight save fails/aborts without updating backend boot_order, restore editable dirty state
  useEffect(() => {
    if (!busy && draft.status === "saving") {
      dispatch({ type: "SAVE_ABORTED" });
    }
  }, [busy, draft.status]);

  const orderDirty = draft.status === "dirty";
  const controlsDisabled = busy || draft.status === "saving";

  const orderedEntries: BootEntry[] = draft.draftOrder
    .map((id) => state.entries.find((e) => e.id === id))
    .filter((e): e is BootEntry => Boolean(e));

  const unorderedEntries = state.entries.filter((e) => !draft.draftOrder.includes(e.id));

  const healthBadge = (health: HealthStatus) => {
    switch (health) {
      case "healthy":
        return (
          <span className="bp-badge-emerald inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {t.healthHealthy}
          </span>
        );
      case "orphaned_partition":
        return (
          <span className="bp-badge-rose inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
            {t.healthOrphaned}
          </span>
        );
      case "missing_efi_file":
        return (
          <span className="bp-badge-rose inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
            {t.healthMissingEfi}
          </span>
        );
      case "hardware_device":
        return (
          <span className="bp-badge-neutral rounded-full px-2 py-0.5 text-[11px]">
            {t.healthHardware}
          </span>
        );
      default:
        return (
          <span className="bp-badge-amber rounded-full px-2 py-0.5 text-[11px] font-medium">
            {t.healthUnverified}
          </span>
        );
    }
  };

  return (
    <div className="bp-animate-in space-y-6" data-bp-order-state={draft.status}>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="bp-text text-2xl font-bold tracking-tight">{t.orderTitle}</h1>
          <p className="bp-text-muted mt-1 text-sm">
            {t.orderDescPrefix}{" "}
            <code className="bp-chip bp-accent-text rounded-md px-1.5 py-0.5 font-mono text-xs">
              BootOrder
            </code>{" "}
            {t.orderDescSuffix}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {orderDirty && (
            <button
              type="button"
              data-testid="btn-discard-order"
              disabled={controlsDisabled}
              onClick={() => dispatch({ type: "DISCARDED" })}
              className="bp-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-45"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {t.btnUndo}
            </button>
          )}
          <button
            type="button"
            data-testid="btn-save-order"
            disabled={controlsDisabled || !orderDirty}
            onClick={() => {
              dispatch({ type: "SAVE_STARTED" });
              onSaveOrder(draft.draftOrder);
            }}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
              orderDirty ? "bp-accent-btn" : "bp-chip bp-text-faint cursor-not-allowed"
            }`}
          >
            <Save className="h-4 w-4" />
            <span>{orderDirty ? t.btnSaveOrderDirty : t.btnOrderSynced}</span>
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
              data-testid={`order-row-${entry.id}`}
              className={`bp-card group flex flex-col justify-between gap-3.5 rounded-2xl p-4 transition duration-150 sm:flex-row sm:items-center ${
                !entry.active ? "opacity-65" : ""
              }`}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3.5">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-bold tabular-nums ${
                    index === 0 ? "bp-badge-amber" : "bp-chip bp-text-muted"
                  }`}
                >
                  {String(index + 1).padStart(2, "0")}
                </div>

                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${theme.iconWrap}`}
                >
                  <OsGlyph kind={entry.os_kind} className="h-4.5 w-4.5" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="bp-text truncate text-sm font-semibold">{entry.label}</span>
                    <span className="bp-chip bp-accent-text rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                      Boot{entry.id}
                    </span>
                    {index === 0 && (
                      <span className="bp-badge-amber rounded-full px-2 py-0.5 text-[11px] font-medium">
                        {t.badgeDefaultFirst}
                      </span>
                    )}
                    {isCurrent && (
                      <span className="bp-badge-emerald rounded-full px-2 py-0.5 text-[11px] font-medium">
                        {t.badgeCurrentOs}
                      </span>
                    )}
                    {healthBadge(entry.health)}
                  </div>
                  <div className="bp-text-muted mt-1.5 truncate font-mono text-[11px]">
                    {entry.partition_uuid ? `PARTUUID=${entry.partition_uuid}  ` : ""}
                    <span className="bp-text-secondary">
                      {entry.efi_path ?? entry.raw_device_path ?? "-"}
                    </span>
                  </div>
                  {entry.health_detail && (
                    <div className="bp-text-faint mt-1 text-[11px]">{entry.health_detail}</div>
                  )}
                </div>
              </div>

              {/* Action Controls */}
              <div className="flex shrink-0 items-center gap-1.5">
                <div className="bp-inset flex items-center overflow-hidden rounded-xl">
                  <button
                    type="button"
                    disabled={controlsDisabled || index === 0}
                    onClick={() => dispatch({ type: "PINNED_DEFAULT", id: entry.id })}
                    title={t.tipPinDefault}
                    className="p-2 text-amber-500 transition hover:bg-[var(--bp-hover-bg)] disabled:opacity-25"
                  >
                    <Star className="h-3.5 w-3.5" />
                  </button>
                  <div className="h-4 w-px bg-[var(--bp-border)]" />
                  <button
                    type="button"
                    disabled={controlsDisabled || index === 0}
                    onClick={() => dispatch({ type: "MOVED", index, delta: -1 })}
                    title={t.tipMoveUp}
                    className="bp-text-secondary p-2 transition hover:bg-[var(--bp-hover-bg)] disabled:opacity-25"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <div className="h-4 w-px bg-[var(--bp-border)]" />
                  <button
                    type="button"
                    disabled={controlsDisabled || index === orderedEntries.length - 1}
                    onClick={() => dispatch({ type: "MOVED", index, delta: 1 })}
                    title={t.tipMoveDown}
                    className="bp-text-secondary p-2 transition hover:bg-[var(--bp-hover-bg)] disabled:opacity-25"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => onToggleActive(entry)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                    entry.active ? "bp-badge-emerald hover:opacity-90" : "bp-btn-ghost"
                  }`}
                >
                  {entry.active ? t.btnEnabled : t.btnDisabled}
                </button>

                <button
                  type="button"
                  disabled={controlsDisabled || isCurrent}
                  onClick={() => onRequestDelete(entry)}
                  title={isCurrent ? t.tipCannotDeleteCurrent : t.tipDeleteEntry}
                  className="bp-inset rounded-xl p-2 text-rose-500 transition hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-25"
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
          <h2 className="bp-text-faint text-xs font-semibold uppercase tracking-[0.14em]">
            {t.unorderedTitle} ({unorderedEntries.length})
          </h2>
          {unorderedEntries.map((entry) => (
            <div
              key={entry.id}
              className="bp-card-subtle flex items-center justify-between rounded-xl px-4 py-3 text-sm"
            >
              <div className="flex items-center gap-2.5">
                <span className="bp-text-muted font-mono text-xs">Boot{entry.id}</span>
                <span className="bp-text font-medium">{entry.label}</span>
              </div>
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => dispatch({ type: "ADDED_TO_ORDER", id: entry.id })}
                className="bp-accent-pill inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium transition hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.btnAddToOrder}
              </button>
            </div>
          ))}
        </div>
      )}

      {/* UEFI Timeout Card */}
      <div className="bp-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
        <div className="flex items-center gap-3.5">
          <div className="bp-accent-pill flex h-10 w-10 items-center justify-center rounded-xl">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <div className="bp-text text-sm font-semibold">{t.timeoutTitle}</div>
            <div className="bp-text-muted mt-0.5 text-xs">{t.timeoutDesc}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="bp-inset flex items-center gap-1 rounded-xl p-1">
            {TIMEOUT_PRESETS.map((preset) => {
              const selected = Number.parseInt(draft.timeoutInput, 10) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  disabled={controlsDisabled}
                  onClick={() => dispatch({ type: "TIMEOUT_CHANGED", value: String(preset) })}
                  className={`rounded-lg px-2.5 py-1 font-mono text-xs font-medium transition ${
                    selected ? "bp-accent-btn" : "bp-text-muted hover:bp-text"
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
            value={draft.timeoutInput}
            onChange={(e) => dispatch({ type: "TIMEOUT_CHANGED", value: e.target.value })}
            className="bp-input w-18 rounded-xl px-3 py-1.5 text-center font-mono text-sm tabular-nums"
          />

          <button
            type="button"
            disabled={controlsDisabled}
            onClick={() => {
              dispatch({ type: "TIMEOUT_APPLIED" });
              onSaveTimeout(Math.max(0, Number.parseInt(draft.timeoutInput, 10) || 0));
            }}
            className="bp-badge-emerald inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5" />
            {t.btnApply}
          </button>
        </div>
      </div>
    </div>
  );
}
