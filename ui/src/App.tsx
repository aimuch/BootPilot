import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from "lucide-react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api, isTauriRuntime } from "./api";
import { BackupView } from "./components/BackupView";
import { BootOrderView } from "./components/BootOrderView";
import { ConfirmModal } from "./components/ConfirmModal";
import { QuickSwitchView } from "./components/QuickSwitchView";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { SystemToolsView } from "./components/SystemToolsView";
import { getDictionary } from "./i18n";
import {
  appMachineReducer,
  createInitialAppState,
  describeAppSnapshot,
} from "./machines/appMachine";
import { normalizeError } from "./machines/errors";
import {
  DEFAULT_SETTINGS,
  type AppInfo,
  type AppSettings,
  type AutoBackupItem,
  type BackupPayload,
  type BootEntry,
  type CliStatus,
  type RtcMode,
} from "./types";
import { checkForUpdates } from "./updates";

declare global {
  interface Window {
    __BOOTPILOT_DEBUG__?: ReturnType<typeof describeAppSnapshot>;
  }
}

function resolveTheme(mode: AppSettings["theme_mode"]): "dark" | "light" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return "dark";
}

export default function App() {
  const [machine, dispatch] = useReducer(
    appMachineReducer,
    DEFAULT_SETTINGS,
    createInitialAppState
  );

  // Auxiliary non-FSM metadata
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [cliStatus, setCliStatus] = useState<CliStatus | null>(null);
  const [installingCli, setInstallingCli] = useState(false);
  const [backups, setBackups] = useState<AutoBackupItem[]>([]);
  const [backingUp, setBackingUp] = useState(false);

  const firmwareReqRef = useRef(0);
  const updateReqRef = useRef(0);
  const autoCheckedRef = useRef(false);
  const settingsInFlightRef = useRef(false);

  const settings = machine.settingsSync.settings;
  const t = useMemo(() => getDictionary(settings.language), [settings.language]);

  const report =
    machine.firmware.status === "ready" || machine.firmware.status === "refreshing"
      ? machine.firmware.report
      : null;

  const firmwareError =
    machine.firmware.status === "elevation_required" ||
    machine.firmware.status === "relaunching" ||
    machine.firmware.status === "load_error"
      ? machine.firmware.error
      : null;

  const loading =
    machine.firmware.status === "booting" || machine.firmware.status === "refreshing";
  const busy = machine.mutation.status === "executing";
  const relaunching = machine.firmware.status === "relaunching";
  const savingSettings = machine.settingsSync.status === "saving";
  const modal = machine.mutation.status === "confirming" ? machine.mutation.action : null;

  const updateInfo =
    machine.update.status === "available" || machine.update.status === "up_to_date"
      ? machine.update.info
      : null;
  const updateError = machine.update.status === "error" ? machine.update.error.message : null;
  const checkingUpdate = machine.update.status === "checking";

  // Publish live read-only state snapshot for DX DevTools & AX agent inspection
  const debugSnapshot = useMemo(() => describeAppSnapshot(machine), [machine]);
  useEffect(() => {
    window.__BOOTPILOT_DEBUG__ = debugSnapshot;
  }, [debugSnapshot]);

  // Apply theme mode, accent palette, and document language live
  useEffect(() => {
    const apply = () => {
      const resolved = resolveTheme(settings.theme_mode);
      document.documentElement.dataset.theme = resolved;
      document.documentElement.dataset.accent = settings.accent_color;
      document.documentElement.lang = settings.language;
      document.title =
        settings.language === "en-US"
          ? "BootPilot — UEFI Dual-Boot Manager"
          : "BootPilot — 主板 UEFI 双系统管理";
    };
    apply();

    if (settings.theme_mode === "system" && window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: light)");
      mq.addEventListener("change", apply);
      return () => mq.removeEventListener("change", apply);
    }
  }, [settings.theme_mode, settings.accent_color, settings.language]);

  // Single-timer auto-dismiss for current toast (cancels cleanly on replace/unmount)
  useEffect(() => {
    if (!machine.toast) return;
    const toastId = machine.toast.id;
    const timer = window.setTimeout(() => {
      dispatch({ type: "TOAST_DISMISSED", id: toastId });
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [machine.toast]);

  const showToast = useCallback(
    (kind: "ok" | "err", text: string, code?: ReturnType<typeof normalizeError>["code"]) => {
      dispatch({ type: "TOAST_SHOWN", kind, text, code });
    },
    []
  );

  const refreshBackups = useCallback(async () => {
    try {
      const list = await api.listAutoBackups();
      setBackups(list);
    } catch {
      // ignore backup list errors
    }
  }, []);

  const refresh = useCallback(async () => {
    const requestId = firmwareReqRef.current + 1;
    firmwareReqRef.current = requestId;
    dispatch({ type: "FIRMWARE_REFRESH_STARTED", requestId });
    try {
      const diag = await api.diagnose();
      dispatch({ type: "FIRMWARE_REFRESH_SUCCEEDED", requestId, report: diag });
    } catch (err) {
      dispatch({
        type: "FIRMWARE_REFRESH_FAILED",
        requestId,
        error: normalizeError(err),
      });
    }
  }, []);

  // Initial load: settings, app info, diagnostics, recent backups
  useEffect(() => {
    void (async () => {
      try {
        const [loadedSettings, info, cli] = await Promise.all([
          api.getSettings(),
          api.getAppInfo(),
          api.getCliStatus(),
        ]);
        dispatch({
          type: "SETTINGS_LOADED",
          settings: { ...DEFAULT_SETTINGS, ...loadedSettings },
        });
        setAppInfo(info);
        setCliStatus(cli);
      } catch {
        dispatch({ type: "SETTINGS_LOADED", settings: DEFAULT_SETTINGS });
      }
      void refreshBackups();
    })();
    void refresh();
  }, [refresh, refreshBackups]);

  // Live synchronization with Tauri System Tray events
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void api
      .subscribeTrayEvents({
        onStateChanged: () => {
          void refresh();
        },
        onTrayError: (error) => {
          showToast("err", error.message, error.code);
        },
      })
      .then((unlisten) => {
        cleanup = unlisten;
      });
    return () => {
      cleanup?.();
    };
  }, [refresh, showToast]);

  // Serialized Settings Save Flush: prevents concurrent toggle races & stale rollbacks
  useEffect(() => {
    if (machine.settingsSync.status !== "saving" || settingsInFlightRef.current) {
      return;
    }
    const toSave = machine.settingsSync.settings;
    const prevCommitted = machine.settingsSync.lastCommitted;
    settingsInFlightRef.current = true;

    void (async () => {
      try {
        const saved = await api.saveSettings(toSave);
        const merged = { ...DEFAULT_SETTINGS, ...saved };
        settingsInFlightRef.current = false;
        dispatch({ type: "SETTINGS_SAVE_SUCCEEDED", saved: merged });
        if (prevCommitted.launch_at_startup !== merged.launch_at_startup) {
          showToast(
            "ok",
            merged.launch_at_startup ? t.toastAutostartEnabled : t.toastAutostartDisabled
          );
        }
        if (prevCommitted.backup_dir !== merged.backup_dir) {
          void refreshBackups();
        }
      } catch (err) {
        const norm = normalizeError(err);
        settingsInFlightRef.current = false;
        dispatch({ type: "SETTINGS_SAVE_FAILED" });
        showToast("err", norm.message, norm.code);
      }
    })();
  }, [machine.settingsSync, refreshBackups, showToast, t]);

  const performUpdateCheck = useCallback(
    async (silent = false) => {
      const requestId = updateReqRef.current + 1;
      updateReqRef.current = requestId;
      dispatch({ type: "UPDATE_CHECK_STARTED", requestId });
      try {
        const version = appInfo?.version ?? "0.1.3";
        const os = appInfo?.os ?? report?.state.host_os ?? "linux";
        const res = await checkForUpdates(version, settings.update_channel, os);
        dispatch({ type: "UPDATE_CHECK_SUCCEEDED", requestId, info: res });
        if (!silent) {
          if (res.has_update) {
            showToast("ok", `${t.updateAvailable}: v${res.latest_version}`);
          } else {
            showToast("ok", `${t.updateUpToDate} (v${res.current_version})`);
          }
        }
      } catch (err) {
        const norm = normalizeError(err);
        dispatch({ type: "UPDATE_CHECK_FAILED", requestId, error: norm });
        if (!silent) {
          showToast("err", norm.message, norm.code);
        }
      }
    },
    [appInfo, report?.state.host_os, settings.update_channel, showToast, t]
  );

  // Silent auto-check on launch when enabled
  useEffect(() => {
    if (machine.settingsSync.status === "loading" || !appInfo || autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    if (settings.auto_check_updates) {
      void performUpdateCheck(true);
    }
  }, [machine.settingsSync.status, appInfo, settings.auto_check_updates, performUpdateCheck]);

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    dispatch({ type: "SETTINGS_PATCH_REQUESTED", patch });
  };

  const handleResetSettings = async () => {
    try {
      const defaults = await api.resetSettings();
      dispatch({
        type: "SETTINGS_RESET_SUCCEEDED",
        defaults: { ...DEFAULT_SETTINGS, ...defaults },
      });
      void refreshBackups();
      showToast("ok", t.resetAllConfirm);
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    }
  };

  const handlePickBackupDir = async () => {
    if (!isTauriRuntime()) {
      showToast("ok", t.mockNotice);
      return;
    }
    try {
      const picked = await open({
        directory: true,
        multiple: false,
        defaultPath: settings.backup_dir || appInfo?.default_backup_dir,
      });
      if (typeof picked === "string" && picked.trim().length > 0) {
        handleUpdateSettings({ backup_dir: picked });
        showToast("ok", t.toastSettingsSaved);
      }
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    }
  };

  const handleOpenBackupDir = async () => {
    try {
      await api.openBackupFolder();
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    }
  };

  const handleRunQuickBackup = async () => {
    setBackingUp(true);
    try {
      const res = await api.runQuickBackup();
      await refreshBackups();
      showToast("ok", t.toastQuickBackupDone(res.entries_count, res.path));
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    } finally {
      setBackingUp(false);
    }
  };

  const handleOpenUrl = async (url: string) => {
    try {
      await api.openExternalUrl(url);
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    }
  };

  const handleInstallCli = async () => {
    setInstallingCli(true);
    try {
      const updated = await api.installCliToPath();
      setCliStatus(updated);
      showToast("ok", t.toastCliInstalled(updated.resolved_path ?? updated.detail));
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    } finally {
      setInstallingCli(false);
    }
  };

  const handleRelaunchElevated = async () => {
    dispatch({ type: "ELEVATION_RELAUNCH_STARTED" });
    try {
      await api.relaunchElevated();
      await refresh();
    } catch (err) {
      dispatch({ type: "ELEVATION_RELAUNCH_FAILED", error: normalizeError(err) });
    }
  };

  const runAction = async (label: string, fn: () => Promise<void>, successText?: string) => {
    if (machine.mutation.status === "executing") return;
    dispatch({ type: "MUTATION_STARTED", label });
    try {
      await fn();
      await refresh();
      void refreshBackups();
      if (successText) showToast("ok", successText);
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
    } finally {
      dispatch({ type: "MUTATION_FINISHED" });
    }
  };

  const executeRebootTo = (entry: BootEntry) =>
    void runAction(
      `reboot_to:${entry.id}`,
      () => api.setBootNext(entry.id, true).then(() => undefined),
      t.toastRebootTo(entry.id, entry.label)
    );

  const executeRebootFirmware = () =>
    void runAction("reboot_firmware", () => api.rebootToFirmware(), t.toastRebootBios);

  const handleConfirmModal = async () => {
    if (!modal) return;
    const currentModal = modal;

    if (currentModal.kind === "reboot_to") {
      await runAction(
        `reboot_to:${currentModal.entry.id}`,
        () => api.setBootNext(currentModal.entry.id, true).then(() => undefined),
        t.toastRebootTo(currentModal.entry.id, currentModal.entry.label)
      );
    } else if (currentModal.kind === "reboot_firmware") {
      await runAction("reboot_firmware", () => api.rebootToFirmware(), t.toastRebootBios);
    } else if (currentModal.kind === "delete") {
      await runAction(
        `delete:${currentModal.entry.id}`,
        () => api.deleteEntry(currentModal.entry.id, false).then(() => undefined),
        t.toastDeleted(currentModal.entry.id)
      );
    }
  };

  const handleExportBackup = async (): Promise<BackupPayload | null> => {
    if (machine.mutation.status === "executing") return null;
    dispatch({ type: "MUTATION_STARTED", label: "export_backup" });
    try {
      const defaultName = `bootpilot-nvram-${new Date().toISOString().slice(0, 10)}.json`;
      if (isTauriRuntime()) {
        const selectedPath = await save({
          defaultPath: defaultName,
          filters: [{ name: "BootPilot NVRAM Backup", extensions: ["json"] }],
        });
        if (!selectedPath) {
          return null;
        }
        const payload = await api.saveBackupFile(selectedPath);
        showToast("ok", t.toastExportedTo(payload.entries.length, selectedPath));
        return payload;
      }

      const payload = await api.exportBackup();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = defaultName;
      a.click();
      URL.revokeObjectURL(url);
      showToast("ok", t.toastExported(payload.entries.length));
      return payload;
    } catch (err) {
      const norm = normalizeError(err);
      showToast("err", norm.message, norm.code);
      return null;
    } finally {
      dispatch({ type: "MUTATION_FINISHED" });
    }
  };

  const elevationBlocked =
    machine.firmware.status === "elevation_required" || machine.firmware.status === "relaunching";

  return (
    <div
      className="bp-canvas flex h-screen overflow-hidden"
      data-bp-tab={machine.activeTab}
      data-bp-firmware-state={machine.firmware.status}
      data-bp-firmware-error-code={firmwareError?.code ?? ""}
      data-bp-mutation-state={machine.mutation.status}
      data-bp-update-state={machine.update.status}
      data-bp-settings-state={machine.settingsSync.status}
      data-bp-allowed-actions={debugSnapshot.allowedActions.join(",")}
    >
      <Sidebar
        t={t}
        version={appInfo?.version ?? "0.1.3"}
        activeTab={machine.activeTab}
        onSelectTab={(tab) => dispatch({ type: "TAB_SELECTED", tab })}
        report={report}
        firmwareStatus={machine.firmware.status}
        loading={loading}
        hasUpdate={machine.update.status === "available"}
        onRefresh={() => void refresh()}
      />

      <main className="relative flex-1 overflow-y-auto px-6 py-7 lg:px-10 lg:py-8">
        {/* Floating Toast */}
        {machine.toast && (
          <div
            className="bp-animate-in fixed right-6 top-5 z-40 max-w-md"
            data-testid="bp-toast"
            data-bp-toast-kind={machine.toast.kind}
            data-bp-error-code={machine.toast.code ?? ""}
          >
            <div
              className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl"
              style={
                machine.toast.kind === "ok"
                  ? {
                      backgroundColor: "var(--bp-toast-ok-bg)",
                      color: "var(--bp-toast-ok-text)",
                      borderColor: "var(--bp-emerald-border)",
                    }
                  : {
                      backgroundColor: "var(--bp-toast-err-bg)",
                      color: "var(--bp-toast-err-text)",
                      borderColor: "var(--bp-rose-border)",
                    }
              }
            >
              {machine.toast.kind === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              )}
              <span className="flex-1 leading-snug">{machine.toast.text}</span>
              <button
                type="button"
                onClick={() => dispatch({ type: "TOAST_DISMISSED", id: machine.toast?.id })}
                className="rounded-md p-0.5 opacity-70 transition hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Settings Tab is always accessible even if UEFI read failed */}
        {machine.activeTab === "settings" ? (
          <div className="mx-auto max-w-5xl pb-8">
            <SettingsView
              t={t}
              settings={settings}
              appInfo={appInfo}
              cliStatus={cliStatus}
              installingCli={installingCli}
              hostOs={report?.state.host_os ?? appInfo?.os ?? "unknown"}
              backups={backups}
              updateInfo={updateInfo}
              updateError={updateError}
              checkingUpdate={checkingUpdate}
              saving={savingSettings}
              backingUp={backingUp}
              onUpdateSettings={handleUpdateSettings}
              onResetSettings={() => void handleResetSettings()}
              onPickBackupDir={() => void handlePickBackupDir()}
              onOpenBackupDir={() => void handleOpenBackupDir()}
              onRunQuickBackup={() => void handleRunQuickBackup()}
              onInstallCli={() => void handleInstallCli()}
              onCheckUpdate={() => void performUpdateCheck(false)}
              onOpenUrl={(url) => void handleOpenUrl(url)}
            />
          </div>
        ) : machine.firmware.status === "booting" ? (
          /* Polished Loading State */
          <div
            className="mx-auto flex h-full max-w-xl flex-col items-center justify-center"
            data-testid="bp-loading-card"
          >
            <div className="bp-card flex w-full flex-col items-center rounded-3xl p-10 text-center">
              <div className="bp-accent-pill relative flex h-14 w-14 items-center justify-center rounded-2xl">
                <Cpu className="h-7 w-7 animate-pulse" />
              </div>
              <h2 className="bp-text mt-5 text-base font-semibold">{t.loadingTitle}</h2>
              <p className="bp-text-muted mt-1.5 text-xs">{t.loadingSub}</p>
              <div className="bp-inset mt-6 h-1.5 w-48 overflow-hidden rounded-full">
                <div className="bp-accent-btn h-full w-1/2 animate-pulse rounded-full" />
              </div>
            </div>
          </div>
        ) : firmwareError ? (
          /* Dedicated Structured-Error Recovery Screen */
          <div
            className="mx-auto flex h-full max-w-xl flex-col items-center justify-center"
            data-testid="bp-recovery-card"
            data-bp-error-code={firmwareError.code}
          >
            <div className="bp-card bp-animate-in relative w-full overflow-hidden rounded-3xl p-8">
              <div
                className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${
                  elevationBlocked
                    ? "from-amber-400 via-orange-500 to-transparent"
                    : "from-rose-500 via-pink-500 to-transparent"
                }`}
              />

              <div className="relative flex items-start gap-4">
                <div
                  className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl ${
                    elevationBlocked ? "bp-badge-amber" : "bp-badge-rose"
                  }`}
                >
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="bp-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {elevationBlocked ? t.needAuthBadge : t.readFailedBadge}
                    </span>
                    <span className="bp-chip rounded-md px-1.5 py-0.5 font-mono text-[10px] opacity-80">
                      {firmwareError.code}
                    </span>
                  </div>
                  <h2 className="bp-text mt-2 text-lg font-bold tracking-tight">
                    {elevationBlocked ? t.needAuthTitle : t.readFailedTitle}
                  </h2>
                  <p className="bp-text-secondary mt-2 text-sm leading-relaxed">
                    {elevationBlocked ? t.needAuthDesc : t.readFailedDesc}
                  </p>
                </div>
              </div>

              <div className="bp-inset mt-5 rounded-xl p-3.5">
                <div className="bp-text-muted flex items-center gap-1.5 text-[11px] font-medium">
                  <Terminal className="h-3.5 w-3.5" />
                  <span>{t.backendDetail}</span>
                </div>
                <div className="mt-1.5 break-words font-mono text-xs leading-relaxed text-rose-500">
                  {firmwareError.message}
                </div>
                {firmwareError.hint && !elevationBlocked && (
                  <div className="bp-text-muted mt-2 border-t border-[var(--bp-border)] pt-2 text-xs">
                    {firmwareError.hint}
                  </div>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                {elevationBlocked && (
                  <button
                    type="button"
                    data-testid="btn-relaunch-admin"
                    disabled={relaunching}
                    onClick={() => void handleRelaunchElevated()}
                    className="bp-accent-btn inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>{relaunching ? t.relaunchingAdmin : t.relaunchAdmin}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="btn-retry-read"
                  disabled={loading}
                  onClick={() => void refresh()}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition disabled:opacity-50 ${
                    elevationBlocked ? "bp-btn-ghost" : "bp-accent-btn flex-1 font-semibold"
                  }`}
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                  <span>{loading ? t.retrying : t.retryRead}</span>
                </button>
              </div>

              {elevationBlocked && (
                <div className="bp-text-muted mt-5 border-t border-[var(--bp-border)] pt-4 text-xs leading-relaxed">
                  <span className="bp-text font-medium">{t.uacTipLabel}</span>
                  {t.uacTipPrefix}
                  <code className="bp-chip bp-accent-text rounded px-1.5 py-0.5 font-mono text-[11px]">
                    register-elevated-task.ps1
                  </code>
                  .
                </div>
              )}
            </div>
          </div>
        ) : (
          report && (
            <div className="mx-auto max-w-5xl pb-8">
              {machine.activeTab === "quick" && (
                <QuickSwitchView
                  t={t}
                  state={report.state}
                  busy={busy}
                  onRequestRebootTo={(entry) =>
                    settings.confirm_before_reboot
                      ? dispatch({
                          type: "MUTATION_CONFIRM_OPENED",
                          action: { kind: "reboot_to", entry },
                        })
                      : executeRebootTo(entry)
                  }
                  onSetBootNextOnly={(entry) =>
                    void runAction(
                      `set_boot_next:${entry.id}`,
                      () => api.setBootNext(entry.id, false).then(() => undefined),
                      t.toastSetNext(entry.id, entry.label)
                    )
                  }
                  onClearBootNext={() =>
                    void runAction(
                      "clear_boot_next",
                      () => api.clearBootNext().then(() => undefined),
                      t.toastClearedNext
                    )
                  }
                  onSetDefault={(entry) => {
                    const nextOrder = [
                      entry.id,
                      ...report.state.boot_order.filter((id) => id !== entry.id),
                    ];
                    void runAction(
                      `set_default:${entry.id}`,
                      () => api.setBootOrder(nextOrder).then(() => undefined),
                      t.toastSetDefault(entry.label)
                    );
                  }}
                  onRequestRebootFirmware={() =>
                    settings.confirm_before_reboot
                      ? dispatch({
                          type: "MUTATION_CONFIRM_OPENED",
                          action: { kind: "reboot_firmware" },
                        })
                      : executeRebootFirmware()
                  }
                />
              )}

              {machine.activeTab === "order" && (
                <BootOrderView
                  t={t}
                  state={report.state}
                  busy={busy}
                  onSaveOrder={(ids) =>
                    void runAction(
                      "set_boot_order",
                      () => api.setBootOrder(ids).then(() => undefined),
                      t.toastSavedOrder
                    )
                  }
                  onToggleActive={(entry) =>
                    void runAction(
                      `toggle_active:${entry.id}`,
                      () => api.setEntryActive(entry.id, !entry.active).then(() => undefined),
                      t.toastToggledEntry(entry.active, entry.id)
                    )
                  }
                  onRequestDelete={(entry) =>
                    dispatch({
                      type: "MUTATION_CONFIRM_OPENED",
                      action: { kind: "delete", entry },
                    })
                  }
                  onSaveTimeout={(seconds) =>
                    void runAction(
                      `set_timeout:${seconds}`,
                      () => api.setTimeoutSeconds(seconds).then(() => undefined),
                      t.toastSavedTimeout(seconds)
                    )
                  }
                />
              )}

              {machine.activeTab === "tools" && (
                <SystemToolsView
                  t={t}
                  report={report}
                  busy={busy}
                  onSetGrubMode={(pure) =>
                    void runAction(
                      `set_grub:${pure}`,
                      () => api.setGrubMode(pure).then(() => undefined),
                      t.toastGrubChanged(pure)
                    )
                  }
                  onSetRtcMode={(mode: RtcMode) =>
                    void runAction(
                      `set_rtc:${mode}`,
                      () => api.setRtcMode(mode).then(() => undefined),
                      t.toastRtcChanged(mode)
                    )
                  }
                  onSetFastStartup={(enabled) =>
                    void runAction(
                      `set_fast_startup:${enabled}`,
                      () => api.setFastStartup(enabled).then(() => undefined),
                      t.toastFastStartupChanged(enabled)
                    )
                  }
                />
              )}

              {machine.activeTab === "backup" && (
                <BackupView
                  t={t}
                  busy={busy}
                  onExport={handleExportBackup}
                  onDiff={(payload) => api.diffBackup(payload)}
                  onRestore={(payload, dryRun) => api.restoreBackup(payload, dryRun)}
                />
              )}
            </div>
          )
        )}
      </main>

      <ConfirmModal
        open={modal !== null}
        busy={busy}
        danger={modal?.kind === "delete"}
        cancelLabel={t.btnCancel}
        busyLabel={t.btnExecuting}
        title={
          modal?.kind === "reboot_to"
            ? t.modalRebootToTitle(modal.entry.label)
            : modal?.kind === "reboot_firmware"
              ? t.modalBiosTitle
              : modal?.kind === "delete"
                ? t.modalDeleteTitle(modal.entry.id)
                : ""
        }
        description={
          modal?.kind === "reboot_to"
            ? t.modalRebootToDesc(modal.entry.id, modal.entry.label)
            : modal?.kind === "reboot_firmware"
              ? t.modalBiosDesc
              : modal?.kind === "delete"
                ? t.modalDeleteDesc(modal.entry.id, modal.entry.label)
                : ""
        }
        confirmLabel={modal?.kind === "delete" ? t.modalConfirmDelete : t.modalConfirmReboot}
        onCancel={() => dispatch({ type: "MUTATION_CONFIRM_CANCELLED" })}
        onConfirm={() => void handleConfirmModal()}
      />
    </div>
  );
}
