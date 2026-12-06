import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  DEFAULT_SETTINGS,
  type AppInfo,
  type AppSettings,
  type AutoBackupItem,
  type BackupPayload,
  type BootEntry,
  type DiagnosticReport,
  type NavTab,
  type RtcMode,
  type UpdateCheckResult,
} from "./types";
import { checkForUpdates } from "./updates";

type ModalAction =
  | { kind: "reboot_to"; entry: BootEntry }
  | { kind: "reboot_firmware" }
  | { kind: "delete"; entry: BootEntry };

function isElevationError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("elevation required") ||
    lower.includes("administrator") ||
    lower.includes("sesystemenvironmentprivilege") ||
    lower.includes("privilege") ||
    lower.includes("root permission")
  );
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
  const [activeTab, setActiveTab] = useState<NavTab>("quick");
  const [report, setReport] = useState<DiagnosticReport | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [relaunching, setRelaunching] = useState(false);
  const [busy, setBusy] = useState(false);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [backups, setBackups] = useState<AutoBackupItem[]>([]);
  const [backingUp, setBackingUp] = useState(false);

  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const autoCheckedRef = useRef(false);

  const [toast, setToast] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [modal, setModal] = useState<ModalAction | null>(null);

  const t = useMemo(() => getDictionary(settings.language), [settings.language]);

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

  const showToast = useCallback((kind: "ok" | "err", text: string) => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  const refreshBackups = useCallback(async () => {
    try {
      const list = await api.listAutoBackups();
      setBackups(list);
    } catch {
      // ignore backup list errors
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const diag = await api.diagnose();
      setReport(diag);
      setLoadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(msg);
      setReport((prev) => {
        if (prev) {
          showToast("err", msg);
        }
        return prev;
      });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  // Initial load: settings, app info, diagnostics, recent backups
  useEffect(() => {
    void (async () => {
      try {
        const [loadedSettings, info] = await Promise.all([api.getSettings(), api.getAppInfo()]);
        setSettings({ ...DEFAULT_SETTINGS, ...loadedSettings });
        setAppInfo(info);
      } catch {
        // fall back to defaults
      } finally {
        setSettingsLoaded(true);
      }
      void refreshBackups();
    })();
    void refresh();
  }, [refresh, refreshBackups]);

  const performUpdateCheck = useCallback(
    async (silent = false) => {
      setCheckingUpdate(true);
      setUpdateError(null);
      try {
        const version = appInfo?.version ?? "0.1.2";
        const os = appInfo?.os ?? report?.state.host_os ?? "linux";
        const res = await checkForUpdates(version, settings.update_channel, os);
        setUpdateInfo(res);
        if (!silent) {
          if (res.has_update) {
            showToast("ok", `${t.updateAvailable}: v${res.latest_version}`);
          } else {
            showToast("ok", `${t.updateUpToDate} (v${res.current_version})`);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setUpdateError(msg);
        if (!silent) {
          showToast("err", msg);
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [appInfo, report?.state.host_os, settings.update_channel, showToast, t]
  );

  // Silent auto-check on launch when enabled
  useEffect(() => {
    if (!settingsLoaded || !appInfo || autoCheckedRef.current) return;
    autoCheckedRef.current = true;
    if (settings.auto_check_updates) {
      void performUpdateCheck(true);
    }
  }, [settingsLoaded, appInfo, settings.auto_check_updates, performUpdateCheck]);

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const prev = settings;
    const optimistic: AppSettings = { ...settings, ...patch };
    setSettings(optimistic);
    setSavingSettings(true);
    try {
      const saved = await api.saveSettings(optimistic);
      setSettings({ ...DEFAULT_SETTINGS, ...saved });
      if ("launch_at_startup" in patch) {
        showToast("ok", saved.launch_at_startup ? t.toastAutostartEnabled : t.toastAutostartDisabled);
      }
      if ("backup_dir" in patch) {
        void refreshBackups();
      }
    } catch (err) {
      setSettings(prev);
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleResetSettings = async () => {
    setSavingSettings(true);
    try {
      const defaults = await api.resetSettings();
      setSettings({ ...DEFAULT_SETTINGS, ...defaults });
      void refreshBackups();
      showToast("ok", t.resetAllConfirm);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSettings(false);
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
        await handleUpdateSettings({ backup_dir: picked });
        showToast("ok", t.toastSettingsSaved);
      }
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenBackupDir = async () => {
    try {
      await api.openBackupFolder();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleRunQuickBackup = async () => {
    setBackingUp(true);
    try {
      const res = await api.runQuickBackup();
      await refreshBackups();
      showToast("ok", t.toastQuickBackupDone(res.entries_count, res.path));
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setBackingUp(false);
    }
  };

  const handleOpenUrl = async (url: string) => {
    try {
      await api.openExternalUrl(url);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    }
  };

  const handleRelaunchElevated = async () => {
    setRelaunching(true);
    try {
      await api.relaunchElevated();
      await refresh();
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setRelaunching(false);
    }
  };

  const runAction = async (fn: () => Promise<void>, successText?: string) => {
    setBusy(true);
    try {
      await fn();
      await refresh();
      void refreshBackups();
      if (successText) showToast("ok", successText);
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const executeRebootTo = (entry: BootEntry) =>
    void runAction(
      () => api.setBootNext(entry.id, true).then(() => undefined),
      t.toastRebootTo(entry.id, entry.label)
    );

  const executeRebootFirmware = () =>
    void runAction(() => api.rebootToFirmware(), t.toastRebootBios);

  const handleConfirmModal = async () => {
    if (!modal) return;
    const currentModal = modal;
    setModal(null);

    if (currentModal.kind === "reboot_to") {
      await runAction(
        () => api.setBootNext(currentModal.entry.id, true).then(() => undefined),
        t.toastRebootTo(currentModal.entry.id, currentModal.entry.label)
      );
    } else if (currentModal.kind === "reboot_firmware") {
      await runAction(() => api.rebootToFirmware(), t.toastRebootBios);
    } else if (currentModal.kind === "delete") {
      await runAction(
        () => api.deleteEntry(currentModal.entry.id, false).then(() => undefined),
        t.toastDeleted(currentModal.entry.id)
      );
    }
  };

  const handleExportBackup = async (): Promise<BackupPayload | null> => {
    setBusy(true);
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
      showToast("err", err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const elevationBlocked = loadError !== null && isElevationError(loadError);

  return (
    <div className="bp-canvas flex h-screen overflow-hidden">
      <Sidebar
        t={t}
        version={appInfo?.version ?? "0.1.2"}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        report={report}
        loadError={loadError}
        loading={loading}
        hasUpdate={Boolean(updateInfo?.has_update)}
        onRefresh={() => void refresh()}
      />

      <main className="relative flex-1 overflow-y-auto px-6 py-7 lg:px-10 lg:py-8">
        {/* Floating Toast */}
        {toast && (
          <div className="bp-animate-in fixed right-6 top-5 z-40 max-w-md">
            <div
              className="flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl"
              style={
                toast.kind === "ok"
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
              {toast.kind === "ok" ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              )}
              <span className="flex-1 leading-snug">{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="rounded-md p-0.5 opacity-70 transition hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Settings Tab is always accessible even if UEFI read failed */}
        {activeTab === "settings" ? (
          <div className="mx-auto max-w-5xl pb-8">
            <SettingsView
              t={t}
              settings={settings}
              appInfo={appInfo}
              hostOs={report?.state.host_os ?? appInfo?.os ?? "unknown"}
              backups={backups}
              updateInfo={updateInfo}
              updateError={updateError}
              checkingUpdate={checkingUpdate}
              saving={savingSettings}
              backingUp={backingUp}
              onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
              onResetSettings={() => void handleResetSettings()}
              onPickBackupDir={() => void handlePickBackupDir()}
              onOpenBackupDir={() => void handleOpenBackupDir()}
              onRunQuickBackup={() => void handleRunQuickBackup()}
              onCheckUpdate={() => void performUpdateCheck(false)}
              onOpenUrl={(url) => void handleOpenUrl(url)}
            />
          </div>
        ) : !report ? (
          loading && !loadError ? (
            /* Polished Loading State */
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center">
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
          ) : (
            /* Dedicated Elevation / Diagnostic Recovery Screen */
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center">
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
                    <div className="bp-chip inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                      {elevationBlocked ? t.needAuthBadge : t.readFailedBadge}
                    </div>
                    <h2 className="bp-text mt-2 text-lg font-bold tracking-tight">
                      {elevationBlocked ? t.needAuthTitle : t.readFailedTitle}
                    </h2>
                    <p className="bp-text-secondary mt-2 text-sm leading-relaxed">
                      {elevationBlocked ? t.needAuthDesc : t.readFailedDesc}
                    </p>
                  </div>
                </div>

                {loadError && (
                  <div className="bp-inset mt-5 rounded-xl p-3.5">
                    <div className="bp-text-muted flex items-center gap-1.5 text-[11px] font-medium">
                      <Terminal className="h-3.5 w-3.5" />
                      <span>{t.backendDetail}</span>
                    </div>
                    <div className="mt-1.5 break-words font-mono text-xs leading-relaxed text-rose-500">
                      {loadError}
                    </div>
                  </div>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {elevationBlocked && (
                    <button
                      type="button"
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
          )
        ) : (
          <div className="mx-auto max-w-5xl pb-8">
            {activeTab === "quick" && (
              <QuickSwitchView
                t={t}
                state={report.state}
                busy={busy}
                onRequestRebootTo={(entry) =>
                  settings.confirm_before_reboot
                    ? setModal({ kind: "reboot_to", entry })
                    : executeRebootTo(entry)
                }
                onSetBootNextOnly={(entry) =>
                  void runAction(
                    () => api.setBootNext(entry.id, false).then(() => undefined),
                    t.toastSetNext(entry.id, entry.label)
                  )
                }
                onClearBootNext={() =>
                  void runAction(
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
                    () => api.setBootOrder(nextOrder).then(() => undefined),
                    t.toastSetDefault(entry.label)
                  );
                }}
                onRequestRebootFirmware={() =>
                  settings.confirm_before_reboot
                    ? setModal({ kind: "reboot_firmware" })
                    : executeRebootFirmware()
                }
              />
            )}

            {activeTab === "order" && (
              <BootOrderView
                t={t}
                state={report.state}
                busy={busy}
                onSaveOrder={(ids) =>
                  void runAction(
                    () => api.setBootOrder(ids).then(() => undefined),
                    t.toastSavedOrder
                  )
                }
                onToggleActive={(entry) =>
                  void runAction(
                    () => api.setEntryActive(entry.id, !entry.active).then(() => undefined),
                    t.toastToggledEntry(entry.active, entry.id)
                  )
                }
                onRequestDelete={(entry) => setModal({ kind: "delete", entry })}
                onSaveTimeout={(seconds) =>
                  void runAction(
                    () => api.setTimeoutSeconds(seconds).then(() => undefined),
                    t.toastSavedTimeout(seconds)
                  )
                }
              />
            )}

            {activeTab === "tools" && (
              <SystemToolsView
                t={t}
                report={report}
                busy={busy}
                onSetGrubMode={(pure) =>
                  void runAction(
                    () => api.setGrubMode(pure).then(() => undefined),
                    t.toastGrubChanged(pure)
                  )
                }
                onSetRtcMode={(mode: RtcMode) =>
                  void runAction(
                    () => api.setRtcMode(mode).then(() => undefined),
                    t.toastRtcChanged(mode)
                  )
                }
                onSetFastStartup={(enabled) =>
                  void runAction(
                    () => api.setFastStartup(enabled).then(() => undefined),
                    t.toastFastStartupChanged(enabled)
                  )
                }
              />
            )}

            {activeTab === "backup" && (
              <BackupView
                t={t}
                busy={busy}
                onExport={handleExportBackup}
                onDiff={(payload) => api.diffBackup(payload)}
                onRestore={(payload, dryRun) => api.restoreBackup(payload, dryRun)}
              />
            )}
          </div>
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
        onCancel={() => setModal(null)}
        onConfirm={() => void handleConfirmModal()}
      />
    </div>
  );
}
