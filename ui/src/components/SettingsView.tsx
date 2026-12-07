import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  FolderSearch,
  Globe,
  HardDriveDownload,
  Monitor,
  Moon,
  Palette,
  Power,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import type { Dictionary } from "../i18n";
import type {
  AccentColor,
  AppInfo,
  AppLanguage,
  AppSettings,
  AutoBackupItem,
  CliStatus,
  ThemeMode,
  UpdateChannel,
  UpdateCheckResult,
} from "../types";

interface SettingsViewProps {
  t: Dictionary;
  settings: AppSettings;
  appInfo: AppInfo | null;
  cliStatus: CliStatus | null;
  installingCli: boolean;
  hostOs: string;
  backups: AutoBackupItem[];
  updateInfo: UpdateCheckResult | null;
  updateError: string | null;
  checkingUpdate: boolean;
  saving: boolean;
  backingUp: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onPickBackupDir: () => void;
  onOpenBackupDir: () => void;
  onRunQuickBackup: () => void;
  onInstallCli: () => void;
  onCheckUpdate: () => void;
  onOpenUrl: (url: string) => void;
}

const ACCENT_OPTIONS: {
  id: AccentColor;
  swatch: string;
  nameKey: keyof Pick<
    Dictionary,
    "accentSky" | "accentIndigo" | "accentEmerald" | "accentOrange" | "accentViolet" | "accentRose"
  >;
}[] = [
  { id: "sky", swatch: "from-sky-400 to-blue-600", nameKey: "accentSky" },
  { id: "indigo", swatch: "from-indigo-400 to-indigo-700", nameKey: "accentIndigo" },
  { id: "emerald", swatch: "from-emerald-400 to-teal-600", nameKey: "accentEmerald" },
  { id: "orange", swatch: "from-orange-400 to-amber-600", nameKey: "accentOrange" },
  { id: "violet", swatch: "from-violet-400 to-purple-700", nameKey: "accentViolet" },
  { id: "rose", swatch: "from-rose-400 to-pink-600", nameKey: "accentRose" },
];

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-45 ${
        checked ? "bp-accent-btn border-transparent" : "bp-chip"
      }`}
    >
      <span
        className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-5.5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUnix(ts: number, lang: AppLanguage): string {
  if (!ts) return "-";
  try {
    return new Date(ts * 1000).toLocaleString(lang === "en-US" ? "en-US" : "zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "-";
  }
}

export function SettingsView({
  t,
  settings,
  appInfo,
  cliStatus,
  installingCli,
  hostOs,
  backups,
  updateInfo,
  updateError,
  checkingUpdate,
  saving,
  backingUp,
  onUpdateSettings,
  onResetSettings,
  onPickBackupDir,
  onOpenBackupDir,
  onRunQuickBackup,
  onInstallCli,
  onCheckUpdate,
  onOpenUrl,
}: SettingsViewProps) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const copyCmd = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd((prev) => (prev === cmd ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };
  const autostartDesc =
    hostOs === "windows"
      ? t.autostartDescWin
      : hostOs === "linux"
        ? t.autostartDescLinux
        : t.autostartDescOther;

  const effectiveDir = settings.backup_dir || appInfo?.default_backup_dir || t.backupDirDefault;

  return (
    <div className="bp-animate-in space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="bp-text text-2xl font-bold tracking-tight">{t.settingsTitle}</h1>
          <p className="bp-text-muted mt-1 text-sm">{t.settingsDesc}</p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={onResetSettings}
          className="bp-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-45"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{t.btnResetAll}</span>
        </button>
      </div>

      {/* 1. Appearance & Language */}
      <section className="bp-card rounded-2xl p-5.5">
        <div className="flex items-center gap-3 pb-4 border-b border-[var(--bp-border)]">
          <div className="bp-accent-pill flex h-9 w-9 items-center justify-center rounded-xl">
            <Palette className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="bp-text text-sm font-bold">{t.secAppearance}</h2>
            <p className="bp-text-muted text-xs">{t.secAppearanceSub}</p>
          </div>
        </div>

        <div className="divide-y divide-[var(--bp-border)]">
          {/* Theme Mode */}
          <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
            <div>
              <div className="bp-text text-sm font-semibold">{t.themeModeLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.themeModeDesc}</div>
            </div>
            <div className="bp-inset inline-flex shrink-0 rounded-xl p-1">
              {(
                [
                  { id: "dark" as ThemeMode, label: t.themeDark, icon: Moon },
                  { id: "light" as ThemeMode, label: t.themeLight, icon: Sun },
                  { id: "system" as ThemeMode, label: t.themeSystem, icon: Monitor },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = settings.theme_mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`settings-theme-${opt.id}`}
                    onClick={() => onUpdateSettings({ theme_mode: opt.id })}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      active ? "bp-accent-btn" : "bp-text-muted hover:bp-text"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Color Palette */}
          <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
            <div>
              <div className="bp-text text-sm font-semibold">{t.accentLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.accentDesc}</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {ACCENT_OPTIONS.map((opt) => {
                const selected = settings.accent_color === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`settings-accent-${opt.id}`}
                    title={t[opt.nameKey]}
                    onClick={() => onUpdateSettings({ accent_color: opt.id })}
                    className={`group inline-flex items-center justify-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                      selected
                        ? "bp-accent-pill font-semibold"
                        : "bp-chip hover:border-[var(--bp-border-strong)]"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${opt.swatch} text-white shadow-sm`}
                    >
                      {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <span className="truncate">{t[opt.nameKey]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Display Language */}
          <div className="flex flex-col justify-between gap-3 pt-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <div>
                <div className="bp-text flex items-center gap-1.5 text-sm font-semibold">
                  <Globe className="bp-accent-text h-3.5 w-3.5" />
                  <span>{t.langLabel}</span>
                </div>
                <div className="bp-text-muted mt-0.5 text-xs">{t.langDesc}</div>
              </div>
            </div>
            <div className="bp-inset inline-flex shrink-0 rounded-xl p-1">
              {(
                [
                  { id: "zh-CN" as AppLanguage, label: "简体中文" },
                  { id: "en-US" as AppLanguage, label: "English" },
                ] as const
              ).map((opt) => {
                const active = settings.language === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`settings-lang-${opt.id}`}
                    onClick={() => onUpdateSettings({ language: opt.id })}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                      active ? "bp-accent-btn" : "bp-text-muted hover:bp-text"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Startup, Tray & Safety */}
      <section className="bp-card rounded-2xl p-5.5">
        <div className="flex items-center gap-3 pb-4 border-b border-[var(--bp-border)]">
          <div className="bp-badge-emerald flex h-9 w-9 items-center justify-center rounded-xl">
            <Power className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="bp-text text-sm font-bold">{t.secStartup}</h2>
            <p className="bp-text-muted text-xs">{t.secStartupSub}</p>
          </div>
        </div>

        <div className="divide-y divide-[var(--bp-border)]">
          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <div className="bp-text text-sm font-semibold">{t.autostartLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{autostartDesc}</div>
            </div>
            <Toggle
              checked={settings.launch_at_startup}
              disabled={saving}
              label={t.autostartLabel}
              onChange={(launch_at_startup) => onUpdateSettings({ launch_at_startup })}
            />
          </div>

          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <div className="bp-text text-sm font-semibold">{t.startMinLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.startMinDesc}</div>
            </div>
            <Toggle
              checked={settings.start_minimized}
              disabled={saving}
              label={t.startMinLabel}
              onChange={(start_minimized) => onUpdateSettings({ start_minimized })}
            />
          </div>

          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <div className="bp-text text-sm font-semibold">{t.closeToTrayLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.closeToTrayDesc}</div>
            </div>
            <Toggle
              checked={settings.close_to_tray}
              disabled={saving}
              label={t.closeToTrayLabel}
              onChange={(close_to_tray) => onUpdateSettings({ close_to_tray })}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-4">
            <div>
              <div className="bp-text text-sm font-semibold">{t.confirmRebootLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.confirmRebootDesc}</div>
            </div>
            <Toggle
              checked={settings.confirm_before_reboot}
              disabled={saving}
              label={t.confirmRebootLabel}
              onChange={(confirm_before_reboot) => onUpdateSettings({ confirm_before_reboot })}
            />
          </div>
        </div>
      </section>

      {/* 3. Backup Preferences */}
      <section className="bp-card rounded-2xl p-5.5">
        <div className="flex items-center gap-3 pb-4 border-b border-[var(--bp-border)]">
          <div className="bp-badge-amber flex h-9 w-9 items-center justify-center rounded-xl">
            <Archive className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="bp-text text-sm font-bold">{t.secBackup}</h2>
            <p className="bp-text-muted text-xs">{t.secBackupSub}</p>
          </div>
        </div>

        <div className="divide-y divide-[var(--bp-border)]">
          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <div className="bp-text text-sm font-semibold">{t.autoBackupLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.autoBackupDesc}</div>
            </div>
            <Toggle
              checked={settings.auto_backup_before_write}
              disabled={saving}
              label={t.autoBackupLabel}
              onChange={(auto_backup_before_write) => onUpdateSettings({ auto_backup_before_write })}
            />
          </div>

          <div className="space-y-3 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="bp-text text-sm font-semibold">{t.backupDirLabel}</div>
                <div className="bp-text-muted mt-1 break-all font-mono text-[11px]">
                  {effectiveDir}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onPickBackupDir}
                  className="bp-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium"
                >
                  <FolderSearch className="h-3.5 w-3.5" />
                  <span>{t.btnChooseFolder}</span>
                </button>
                {settings.backup_dir && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onUpdateSettings({ backup_dir: null })}
                    className="bp-btn-ghost rounded-xl px-3 py-1.5 text-xs font-medium"
                  >
                    {t.btnResetBackupDir}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenBackupDir}
                  className="bp-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>{t.btnOpenFolder}</span>
                </button>
                <button
                  type="button"
                  data-testid="btn-backup-now"
                  disabled={backingUp}
                  onClick={onRunQuickBackup}
                  className="bp-accent-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold disabled:opacity-45"
                >
                  <HardDriveDownload className="h-3.5 w-3.5" />
                  <span>{t.btnQuickBackup}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Recent Snapshots */}
          <div className="pt-4">
            <div className="bp-text-muted mb-2.5 text-xs font-semibold">
              {t.recentBackupsTitle} ({backups.length})
            </div>
            {backups.length === 0 ? (
              <div className="bp-inset bp-text-faint rounded-xl px-3.5 py-3 text-xs">
                {t.noRecentBackups}
              </div>
            ) : (
              <div className="space-y-1.5">
                {backups.slice(0, 5).map((item) => (
                  <div
                    key={item.path}
                    className="bp-inset flex items-center justify-between gap-3 rounded-xl px-3.5 py-2 text-xs"
                  >
                    <span className="bp-text-secondary truncate font-mono text-[11px]">
                      {item.name}
                    </span>
                    <div className="bp-text-faint flex shrink-0 items-center gap-3 font-mono text-[11px] tabular-nums">
                      <span>{formatBytes(item.size_bytes)}</span>
                      <span>{formatUnix(item.modified_unix, settings.language)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 4. Command-Line Interface (bootpilot CLI) */}
      <section className="bp-card rounded-2xl p-5.5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--bp-border)] pb-4">
          <div className="flex items-center gap-3">
            <div className="bp-accent-pill flex h-9 w-9 items-center justify-center rounded-xl">
              <Terminal className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="bp-text text-sm font-bold">{t.secCli}</h2>
                {cliStatus && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      cliStatus.in_path ? "bp-badge-emerald" : "bp-badge-amber"
                    }`}
                  >
                    {cliStatus.in_path ? t.cliReadyBadge : t.cliPendingBadge}
                  </span>
                )}
              </div>
              <p className="bp-text-muted text-xs">{t.secCliSub}</p>
            </div>
          </div>

          <button
            type="button"
            data-testid="btn-install-cli"
            disabled={installingCli || (!cliStatus?.bundled_path && !cliStatus?.in_path)}
            onClick={onInstallCli}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition disabled:opacity-45 ${
              cliStatus?.in_path ? "bp-btn-ghost" : "bp-accent-btn"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>
              {installingCli
                ? t.cliInstalling
                : cliStatus?.in_path
                  ? t.cliReinstallBtn
                  : t.cliInstallBtn}
            </span>
          </button>
        </div>

        <div className="space-y-3 pt-4">
          {cliStatus && (
            <div className="bp-inset bp-text-muted rounded-xl px-3.5 py-2.5 font-mono text-[11px]">
              {cliStatus.detail}
            </div>
          )}

          <div>
            <div className="bp-text-muted mb-2 text-xs font-semibold">{t.cliExamplesTitle}</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                "bootpilot status",
                "bootpilot next win --reboot",
                "bootpilot doctor --json",
              ].map((cmd) => (
                <div
                  key={cmd}
                  className="bp-inset flex items-center justify-between gap-2 rounded-xl px-3 py-2 font-mono text-[11px]"
                >
                  <span className="bp-accent-text truncate">{cmd}</span>
                  <button
                    type="button"
                    onClick={() => void copyCmd(cmd)}
                    className="bp-text-faint shrink-0 rounded p-1 transition hover:bg-[var(--bp-hover-bg)] hover:text-[var(--bp-text)]"
                    title={cmd}
                  >
                    {copiedCmd === cmd ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 5. Updates & About */}
      <section className="bp-card rounded-2xl p-5.5">
        <div className="flex items-center gap-3 pb-4 border-b border-[var(--bp-border)]">
          <div className="bp-badge-violet flex h-9 w-9 items-center justify-center rounded-xl">
            <Sparkles className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="bp-text text-sm font-bold">{t.secUpdates}</h2>
            <p className="bp-text-muted text-xs">{t.secUpdatesSub}</p>
          </div>
        </div>

        <div className="divide-y divide-[var(--bp-border)]">
          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <div className="bp-text text-sm font-semibold">{t.autoUpdateLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.autoUpdateDesc}</div>
            </div>
            <Toggle
              checked={settings.auto_check_updates}
              disabled={saving}
              label={t.autoUpdateLabel}
              onChange={(auto_check_updates) => onUpdateSettings({ auto_check_updates })}
            />
          </div>

          <div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
            <div>
              <div className="bp-text text-sm font-semibold">{t.updateChannelLabel}</div>
              <div className="bp-text-muted mt-0.5 text-xs">{t.updateChannelDesc}</div>
            </div>
            <div className="bp-inset inline-flex shrink-0 rounded-xl p-1">
              {(
                [
                  { id: "stable" as UpdateChannel, label: t.channelStable },
                  { id: "prerelease" as UpdateChannel, label: t.channelPrerelease },
                ] as const
              ).map((opt) => {
                const active = settings.update_channel === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ update_channel: opt.id })}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                      active ? "bp-accent-btn" : "bp-text-muted hover:bp-text"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Update Check Result & About Grid */}
          <div className="space-y-4 pt-4">
            <div className="bp-inset flex flex-col justify-between gap-4 rounded-xl p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="bp-text text-sm font-bold">
                    BootPilot v{appInfo?.version ?? "0.1.3"}
                  </span>
                  {updateInfo &&
                    (updateInfo.has_update ? (
                      <span className="bp-accent-pill rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                        {t.updateAvailable} v{updateInfo.latest_version}
                      </span>
                    ) : (
                      <span className="bp-badge-emerald inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium">
                        <CheckCircle2 className="h-3 w-3" />
                        {t.updateUpToDate}
                      </span>
                    ))}
                </div>
                {updateError && (
                  <div className="mt-1.5 text-xs text-rose-400">{updateError}</div>
                )}
                {updateInfo?.has_update && updateInfo.notes && (
                  <p className="bp-text-muted mt-2 line-clamp-3 whitespace-pre-line text-xs leading-relaxed">
                    {updateInfo.notes}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {updateInfo?.has_update && updateInfo.download_url && (
                  <button
                    type="button"
                    onClick={() => onOpenUrl(updateInfo.download_url!)}
                    className="bp-accent-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t.btnDownloadAsset}</span>
                  </button>
                )}
                {updateInfo?.has_update && (
                  <button
                    type="button"
                    onClick={() => onOpenUrl(updateInfo.release_url)}
                    className="bp-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>{t.btnOpenRelease}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="btn-check-updates"
                  disabled={checkingUpdate}
                  onClick={onCheckUpdate}
                  className="bp-btn-ghost inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium disabled:opacity-45"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
                  <span>{checkingUpdate ? t.btnChecking : t.btnCheckNow}</span>
                </button>
              </div>
            </div>

            {/* Metadata Footer */}
            <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-3">
              <div className="bp-inset rounded-xl px-3.5 py-2.5">
                <div className="bp-text-faint text-[11px]">{t.currentVersionLabel}</div>
                <div className="bp-text mt-0.5 font-mono font-semibold">
                  v{appInfo?.version ?? "0.1.3"}
                </div>
              </div>
              <div className="bp-inset rounded-xl px-3.5 py-2.5">
                <div className="bp-text-faint text-[11px]">{t.platformLabel}</div>
                <div className="bp-text mt-0.5 font-mono font-semibold">
                  {appInfo ? `${appInfo.os} / ${appInfo.arch}` : hostOs}
                </div>
              </div>
              <div className="bp-inset flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
                <div className="min-w-0">
                  <div className="bp-text-faint text-[11px]">{t.btnOpenRepo}</div>
                  <div className="bp-accent-text mt-0.5 truncate font-mono text-[11px]">
                    aimuch/BootPilot
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenUrl(appInfo?.repo_url ?? "https://github.com/aimuch/BootPilot")}
                  className="bp-btn-ghost shrink-0 rounded-lg p-1.5"
                  title={t.btnOpenRepo}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
