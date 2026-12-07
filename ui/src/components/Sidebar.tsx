import {
  ArchiveRestore,
  ListOrdered,
  Power,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { Dictionary } from "../i18n";
import type { FirmwareSessionState } from "../machines/appMachine";
import type { DiagnosticReport, NavTab } from "../types";
import { BootPilotLogo } from "./OsIcon";

interface SidebarProps {
  t: Dictionary;
  version: string;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  report: DiagnosticReport | null;
  firmwareStatus: FirmwareSessionState["status"];
  loading: boolean;
  hasUpdate: boolean;
  onRefresh: () => void;
}

export function Sidebar({
  t,
  version,
  activeTab,
  onSelectTab,
  report,
  firmwareStatus,
  loading,
  hasUpdate,
  onRefresh,
}: SidebarProps) {
  const state = report?.state ?? null;
  const privilege = report?.privilege ?? null;
  const issueCount = report?.issues.length ?? 0;

  const navItems: { id: NavTab; label: string; subtitle: string; icon: typeof Power }[] = [
    { id: "quick", label: t.navQuick, subtitle: t.navQuickSub, icon: Power },
    { id: "order", label: t.navOrder, subtitle: t.navOrderSub, icon: ListOrdered },
    { id: "tools", label: t.navTools, subtitle: t.navToolsSub, icon: Wrench },
    { id: "backup", label: t.navBackup, subtitle: t.navBackupSub, icon: ArchiveRestore },
    { id: "settings", label: t.navSettings, subtitle: t.navSettingsSub, icon: Settings },
  ];

  const isElevationBlocked =
    firmwareStatus === "elevation_required" || firmwareStatus === "relaunching";
  const isLoadError = firmwareStatus === "load_error";
  const hasFailure = isElevationBlocked || isLoadError;

  const hostBadge =
    state?.host_os === "windows"
      ? "Windows UEFI"
      : state?.host_os === "linux"
        ? "Ubuntu / Linux"
        : state?.is_mock
          ? t.hostPreview
          : isElevationBlocked
            ? t.hostAwaitingAuth
            : isLoadError
              ? t.hostLoadError
              : t.hostDetecting;

  const statusDotClass = hasFailure
    ? "bg-rose-400"
    : state?.is_mock
      ? "bg-amber-400"
      : state
        ? "bg-emerald-400 bp-live-dot"
        : "bg-sky-400 animate-pulse";

  return (
    <aside className="bp-sidebar relative flex w-68 shrink-0 flex-col p-4">
      {/* Brand Header */}
      <div className="flex items-center gap-3 px-1.5 pt-1 pb-2">
        <div className="bp-accent-logo relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-white/20">
          <BootPilotLogo className="h-6 w-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="bp-text text-[15px] font-bold tracking-tight">BootPilot</span>
            <span className="bp-chip rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium">
              v{version}
            </span>
          </div>
          <div className="bp-text-muted mt-0.5 truncate text-[11px]">{t.brandSubtitle}</div>
        </div>
      </div>

      {/* Live status pill */}
      <div className="bp-card-subtle mt-3 flex items-center justify-between rounded-xl px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${statusDotClass}`} />
          <span className="bp-text-secondary truncate text-xs font-medium">{hostBadge}</span>
        </div>
        {state && (
          <span className="bp-text-muted shrink-0 font-mono text-[11px] tabular-nums">
            {state.entries.length} {t.entriesUnit}
          </span>
        )}
      </div>

      {/* Primary Navigation */}
      <div className="bp-text-faint mt-5 mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.14em]">
        {t.navSection}
      </div>
      <nav className="flex flex-1 flex-col gap-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const showIssueBadge = item.id === "tools" && issueCount > 0;
          const showUpdateDot = item.id === "settings" && hasUpdate;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`nav-${item.id}`}
              onClick={() => onSelectTab(item.id)}
              className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-150 ${
                active ? "bp-nav-active" : "bp-nav-idle"
              }`}
            >
              {active && (
                <span className="bp-nav-indicator absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full" />
              )}
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  active ? "bp-accent-pill" : "bp-chip opacity-80 group-hover:opacity-100"
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold tracking-tight">{item.label}</span>
                  {showIssueBadge && (
                    <span className="bp-badge-amber flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-bold">
                      {issueCount}
                    </span>
                  )}
                  {showUpdateDot && (
                    <span className="bp-accent-pill rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide">
                      NEW
                    </span>
                  )}
                </div>
                <div className="bp-text-faint truncate text-[11px]">{item.subtitle}</div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* Bottom Engine & Privilege Footer */}
      <div className="mt-4 space-y-2.5">
        <div className="bp-card-subtle rounded-xl p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="bp-text-muted text-[11px]">{t.firmwareBackend}</span>
            <span className="bp-chip rounded-md px-1.5 py-0.5 font-mono text-[11px]">
              {state?.backend_name ?? (hasFailure ? "disconnected" : "connecting")}
            </span>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-[var(--bp-border)] pt-2.5">
            <span className="bp-text-muted text-[11px]">{t.privilegeStatus}</span>
            {privilege ? (
              privilege.is_elevated || privilege.passwordless_configured ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-500">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {privilege.is_elevated ? t.privAdmin : t.privPasswordless}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-500">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  {t.privOnDemand}
                </span>
              )
            ) : isElevationBlocked ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-500">
                <ShieldAlert className="h-3.5 w-3.5" />
                {t.privRequired}
              </span>
            ) : isLoadError ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-500">
                <ShieldAlert className="h-3.5 w-3.5" />
                {t.privUnavailable}
              </span>
            ) : (
              <span className="bp-text-faint text-[11px]">{t.privChecking}</span>
            )}
          </div>

          {state?.is_mock && (
            <div className="bp-badge-amber mt-2.5 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.mockNotice}</span>
            </div>
          )}
        </div>

        <button
          type="button"
          data-testid="btn-refresh-firmware"
          onClick={onRefresh}
          disabled={loading}
          className="bp-btn-ghost flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "bp-accent-text animate-spin" : ""}`}
          />
          <span>{loading ? t.refreshing : t.refreshState}</span>
        </button>
      </div>
    </aside>
  );
}
