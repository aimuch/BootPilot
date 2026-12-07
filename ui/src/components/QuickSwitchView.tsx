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
import type { Dictionary } from "../i18n";
import type { BootEntry, BootState } from "../types";
import { OsGlyph, osTheme } from "./OsIcon";

interface QuickSwitchViewProps {
  t: Dictionary;
  state: BootState;
  busy: boolean;
  onRequestRebootTo: (entry: BootEntry) => void;
  onSetBootNextOnly: (entry: BootEntry) => void;
  onClearBootNext: () => void;
  onSetDefault: (entry: BootEntry) => void;
  onRequestRebootFirmware: () => void;
}

export function QuickSwitchView({
  t,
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
      // Clipboard may be unavailable
    }
  };

  return (
    <div className="bp-animate-in space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="bp-accent-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
            <Sparkles className="h-3 w-3" />
            <span>{t.quickPill}</span>
          </div>
          <h1 className="bp-text mt-2.5 text-2xl font-bold tracking-tight">{t.quickTitle}</h1>
          <p className="bp-text-muted mt-1 text-sm">
            {t.quickDescPrefix}{" "}
            <code className="bp-chip bp-accent-text rounded-md px-1.5 py-0.5 font-mono text-xs">
              BootNext
            </code>{" "}
            {t.quickDescMid}{" "}
            <code className="bp-chip bp-accent-text rounded-md px-1.5 py-0.5 font-mono text-xs">
              BootOrder
            </code>
            {t.quickDescSuffix}
          </p>
        </div>

        {state.timeout_seconds !== null && (
          <div className="bp-card-subtle bp-text-muted flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs">
            <span>{t.firmwareTimeout}</span>
            <span className="bp-text font-mono font-semibold tabular-nums">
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
            <span className="bp-text-muted text-[11px] font-medium uppercase tracking-wider">
              {t.bootCurrentLabel}
            </span>
            <span className="bp-badge-emerald flex h-7 w-7 items-center justify-center rounded-lg">
              <CheckCircle2 className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="bp-text mt-3 truncate text-base font-bold">
            {currentEntry ? currentEntry.label : t.unknownOs}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            <span className="bp-badge-emerald rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
              {state.boot_current ? `Boot${state.boot_current}` : "--"}
            </span>
            <span className="bp-text-faint truncate text-[11px]">{t.currentBootSource}</span>
          </div>
        </div>

        {/* BootOrder[0] */}
        <div className="bp-card relative overflow-hidden rounded-2xl p-4.5">
          <div className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-amber-500/10 blur-2xl" />
          <div className="flex items-center justify-between">
            <span className="bp-text-muted text-[11px] font-medium uppercase tracking-wider">
              {t.bootOrderLabel}
            </span>
            <span className="bp-badge-amber flex h-7 w-7 items-center justify-center rounded-lg">
              <Star className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="bp-text mt-3 truncate text-base font-bold">
            {defaultEntry ? defaultEntry.label : t.unset}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            <span className="bp-badge-amber rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
              {defaultId ? `Boot${defaultId}` : "--"}
            </span>
            <span className="bp-text-faint truncate text-[11px]">{t.normalBootTarget}</span>
          </div>
        </div>

        {/* BootNext */}
        <div
          className={`bp-card relative overflow-hidden rounded-2xl p-4.5 transition ${
            state.boot_next ? "ring-1 ring-[var(--bp-accent-border)]" : ""
          }`}
        >
          <div
            className="pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full blur-2xl"
            style={{
              backgroundColor: state.boot_next ? "var(--bp-accent-soft)" : "transparent",
            }}
          />
          <div className="flex items-center justify-between">
            <span className="bp-text-muted text-[11px] font-medium uppercase tracking-wider">
              {t.bootNextLabel}
            </span>
            {state.boot_next ? (
              <button
                type="button"
                disabled={busy}
                onClick={onClearBootNext}
                className="bp-badge-rose inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium transition hover:opacity-90 disabled:opacity-50"
              >
                <XCircle className="h-3 w-3" />
                {t.cancelBootNext}
              </button>
            ) : (
              <span className="bp-chip bp-text-faint flex h-7 w-7 items-center justify-center rounded-lg">
                <RotateCcw className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
          <div className="bp-text mt-3 truncate text-base font-bold">
            {nextEntry ? nextEntry.label : t.followDefaultOrder}
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            {nextEntry ? (
              <>
                <span className="bp-accent-pill rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums">
                  Boot{nextEntry.id}
                </span>
                <span className="bp-accent-text truncate text-[11px]">{t.bootNextOnceHint}</span>
              </>
            ) : (
              <span className="bp-text-faint text-[11px]">{t.noBootNextHint}</span>
            )}
          </div>
        </div>
      </div>

      {/* OS Hero Cards */}
      <div>
        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="bp-text-muted text-xs font-semibold uppercase tracking-[0.14em]">
            {t.detectedOsTitle} ({osEntries.length})
          </h2>
          <span className="bp-text-faint text-[11px]">{t.allWritesNvramHint}</span>
        </div>

        {osEntries.length === 0 ? (
          <div className="bp-card bp-text-muted rounded-2xl p-8 text-center text-sm">
            {t.noOsEntries}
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
                  data-testid={`os-card-${entry.id}`}
                  className={`group relative flex flex-col justify-between overflow-hidden rounded-2xl p-5.5 transition-all duration-200 hover:-translate-y-0.5 ${theme.cardClass}`}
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
                          <h3 className="bp-text truncate text-[17px] font-bold tracking-tight">
                            {entry.label}
                          </h3>
                          <div className="mt-1.5 flex min-h-[22px] flex-wrap items-center gap-1.5 text-[11px] font-medium">
                            <span className="bp-chip rounded-md px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums">
                              Boot{entry.id}
                            </span>
                            {isCurrent && (
                              <span className="bp-badge-emerald inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                                {t.badgeCurrent}
                              </span>
                            )}
                            {isDefault && (
                              <span className="bp-badge-amber inline-flex items-center gap-1 rounded-full px-2.5 py-0.5">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                {t.badgeDefault}
                              </span>
                            )}
                            {isNext && (
                              <span className="bp-accent-pill inline-flex items-center gap-1 rounded-full px-2.5 py-0.5">
                                <RotateCcw className="h-2.5 w-2.5" />
                                {t.badgeNext}
                              </span>
                            )}
                            {!entry.active && (
                              <span className="bp-badge-rose rounded-full px-2.5 py-0.5">
                                {t.badgeDisabled}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {entry.health === "healthy" && (
                        <span
                          title={entry.health_detail ?? t.healthHealthy}
                          className="bp-badge-emerald flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </div>

                    {/* Hardware Path Inset */}
                    <div className="bp-inset mt-4 space-y-1.5 rounded-xl px-3.5 py-3 font-mono text-[11px]">
                      <div className="bp-text-muted flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <HardDrive className="bp-text-faint h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            ESP: {entry.partition_uuid ?? t.espUnknown}
                          </span>
                        </div>
                        {entry.partition_uuid && (
                          <button
                            type="button"
                            onClick={() => void copyUuid(entry.id, entry.partition_uuid!)}
                            title={t.copyUuidTitle}
                            className="bp-text-faint shrink-0 rounded-md p-1 transition hover:bg-[var(--bp-hover-bg)] hover:text-[var(--bp-text)]"
                          >
                            {copiedId === entry.id ? (
                              <Check className="h-3 w-3 text-emerald-500" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                      <div className="bp-text-secondary truncate pl-5.5">
                        {entry.efi_path ?? entry.raw_device_path ?? "-"}
                      </div>
                    </div>
                  </div>

                  {/* Action Row */}
                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid={`btn-reboot-${entry.id}`}
                      disabled={busy || !entry.active}
                      onClick={() => onRequestRebootTo(entry)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-[13px] font-semibold transition-all disabled:cursor-not-allowed disabled:opacity-45 ${
                        isCurrent ? "bp-btn-ghost" : theme.primaryBtn
                      }`}
                    >
                      <Power className="h-4 w-4 shrink-0" />
                      <span>{isCurrent ? t.btnRebootCurrent : t.btnRebootInto}</span>
                    </button>

                    <button
                      type="button"
                      data-testid={`btn-next-${entry.id}`}
                      disabled={busy || !entry.active}
                      onClick={() => onSetBootNextOnly(entry)}
                      className="bp-btn-ghost whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-medium disabled:opacity-45"
                    >
                      {t.btnNextOnly}
                    </button>

                    {!isDefault && (
                      <button
                        type="button"
                        data-testid={`btn-default-${entry.id}`}
                        disabled={busy}
                        onClick={() => onSetDefault(entry)}
                        className="bp-badge-amber whitespace-nowrap rounded-xl px-3 py-2.5 text-xs font-medium transition hover:opacity-90 disabled:opacity-45"
                      >
                        {t.btnSetDefault}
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
        <div className="pointer-events-none absolute -right-12 top-1/2 h-36 w-36 -translate-y-1/2 rounded-full bg-violet-500/12 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <div className="bp-badge-violet flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
              <Cpu className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="bp-text text-[15px] font-semibold">{t.biosTitle}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    state.firmware_reboot_supported ? "bp-badge-violet" : "bp-badge-neutral"
                  }`}
                >
                  {state.firmware_reboot_supported ? t.biosReady : t.biosCompat}
                </span>
              </div>
              <div className="bp-text-muted mt-1 text-xs">
                {state.firmware_reboot_supported ? t.biosDescReady : t.biosDescCompat}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onRequestRebootFirmware}
            className="bp-badge-violet shrink-0 rounded-xl px-4.5 py-2.5 text-[13px] font-semibold transition hover:opacity-90 disabled:opacity-45"
          >
            {t.btnRebootBios}
          </button>
        </div>
      </div>
    </div>
  );
}
