import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { createStructuredError, normalizeError, type StructuredError } from "./machines/errors";
import {
  DEFAULT_SETTINGS,
  type AppInfo,
  type AppSettings,
  type AutoBackupItem,
  type BackupDiff,
  type BackupPayload,
  type BootState,
  type CliStatus,
  type DiagnosticReport,
  type FastStartupStatus,
  type GrubStatus,
  type QuickBackupResult,
  type RestoreResult,
  type RtcMode,
  type RtcStatus,
} from "./types";

const PREVIEW_SETTINGS_KEY = "bootpilot_preview_settings_v1";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function loadPreviewSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(PREVIEW_SETTINGS_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SETTINGS };
}

function savePreviewSettings(s: AppSettings): AppSettings {
  try {
    localStorage.setItem(PREVIEW_SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
  return s;
}

let previewBackups: AutoBackupItem[] = [
  {
    name: "bootpilot-auto-order-20261206-041200.json",
    path: "/Users/andy/.local/share/dev.bootpilot.desktop/backups/bootpilot-auto-order-20261206-041200.json",
    size_bytes: 3428,
    modified_unix: Math.floor(Date.now() / 1000) - 3600,
  },
];

// Browser-only preview state when opened directly via `vite` without Tauri shell
let browserMockReport: DiagnosticReport = {
  state: {
    backend_name: "browser-preview",
    host_os: "preview",
    is_mock: true,
    boot_current: "0000",
    boot_next: null,
    boot_order: ["0000", "0003", "0001", "0002", "0004"],
    timeout_seconds: 1,
    firmware_reboot_supported: true,
    entries: [
      {
        id: "0000",
        label: "Ubuntu",
        os_kind: "ubuntu",
        active: true,
        partition_uuid: "1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb",
        partition_number: 1,
        efi_path: "\\EFI\\UBUNTU\\SHIMX64.EFI",
        raw_device_path:
          "HD(1,GPT,1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb,0x800,0x100000)/File(\\EFI\\UBUNTU\\SHIMX64.EFI)",
        raw_load_option_b64: null,
        health: "healthy",
        health_detail: "Verified ESP (/dev/nvme4n1p1)",
      },
      {
        id: "0003",
        label: "Windows Boot Manager",
        os_kind: "windows",
        active: true,
        partition_uuid: "e160335d-6994-4431-8561-48c7f9016b61",
        partition_number: 1,
        efi_path: "\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI",
        raw_device_path:
          "HD(1,GPT,e160335d-6994-4431-8561-48c7f9016b61,0x800,0x32000)/File(\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI)",
        raw_load_option_b64: null,
        health: "healthy",
        health_detail: "Verified ESP (/dev/nvme1n1p1)",
      },
      {
        id: "0001",
        label: "UEFI:CD/DVD Drive",
        os_kind: "optical",
        active: true,
        partition_uuid: null,
        partition_number: null,
        efi_path: null,
        raw_device_path: "BBS(129,,0x0)",
        raw_load_option_b64: null,
        health: "hardware_device",
        health_detail: null,
      },
      {
        id: "0002",
        label: "UEFI:Removable Device",
        os_kind: "usb",
        active: true,
        partition_uuid: null,
        partition_number: null,
        efi_path: null,
        raw_device_path: "BBS(130,,0x0)",
        raw_load_option_b64: null,
        health: "hardware_device",
        health_detail: null,
      },
      {
        id: "0004",
        label: "UEFI:Network Device",
        os_kind: "network",
        active: true,
        partition_uuid: null,
        partition_number: null,
        efi_path: null,
        raw_device_path: "BBS(131,,0x0)",
        raw_load_option_b64: null,
        health: "hardware_device",
        health_detail: null,
      },
    ],
  },
  healthy_count: 2,
  orphaned_count: 0,
  missing_efi_count: 0,
  issues: [],
  grub: {
    available: true,
    mode: "pure_single_os",
    timeout_style: "hidden",
    timeout: "0",
    disable_os_prober: "true",
    detail: "Pure single-OS direct boot (os-prober disabled, 0s hidden menu)",
  },
  rtc: {
    supported: true,
    mode: "utc",
    detail: "Hardware clock uses UTC",
  },
  fast_startup: {
    supported: true,
    enabled: false,
    detail: "Fast Startup disabled",
  },
  privilege: {
    host_os: "preview",
    is_elevated: true,
    passwordless_configured: true,
    current_user: "andy",
    detail: "Browser UI preview mode",
    setup_hint:
      "andy ALL=(root) NOPASSWD: /usr/bin/efibootmgr, /usr/sbin/efibootmgr, /usr/bin/systemctl reboot, /usr/bin/systemctl reboot --firmware-setup, /usr/bin/timedatectl set-local-rtc 0, /usr/bin/timedatectl set-local-rtc 1, /usr/sbin/update-grub",
  },
};

async function call<T>(cmd: string, args: Record<string, unknown> = {}, fallback?: () => T): Promise<T> {
  if (isTauriRuntime()) {
    return invoke<T>(cmd, args);
  }
  if (fallback) {
    return fallback();
  }
  throw new Error(`Command ${cmd} unavailable in browser preview`);
}

export const api = {
  getBootState: () =>
    call<BootState>("get_boot_state", {}, () => structuredClone(browserMockReport.state)),
  diagnose: () =>
    call<DiagnosticReport>("diagnose", {}, () => {
      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const mockErr = params.get("mock_error");
        if (mockErr === "elevation") {
          throw createStructuredError(
            "elevation_required",
            "Elevation required: Administrator privilege (SeSystemEnvironmentPrivilege) required to access UEFI NVRAM.",
            {
              recoverable: true,
              hint: "Relaunch BootPilot as Administrator on Windows, or configure sudoers / authenticate via pkexec on Linux.",
            }
          );
        }
        if (mockErr === "unsupported") {
          throw createStructuredError(
            "unsupported",
            "UEFI firmware variables are not supported on this machine (Legacy BIOS mode).",
            {
              recoverable: false,
              hint: "Verify this machine booted in UEFI mode and required platform utilities (e.g. efibootmgr) are installed.",
            }
          );
        }
      }
      return structuredClone(browserMockReport);
    }),
  setBootNext: (id: string, reboot: boolean) =>
    call<BootState>("set_boot_next", { id, reboot }, () => {
      browserMockReport.state.boot_next = reboot ? null : id;
      if (reboot) {
        browserMockReport.state.boot_current = id;
      }
      return structuredClone(browserMockReport.state);
    }),
  clearBootNext: () =>
    call<BootState>("clear_boot_next", {}, () => {
      browserMockReport.state.boot_next = null;
      return structuredClone(browserMockReport.state);
    }),
  setBootOrder: (ids: string[]) =>
    call<BootState>("set_boot_order", { ids }, () => {
      browserMockReport.state.boot_order = [...ids];
      return structuredClone(browserMockReport.state);
    }),
  setEntryActive: (id: string, active: boolean) =>
    call<BootState>("set_entry_active", { id, active }, () => {
      const target = browserMockReport.state.entries.find((e) => e.id === id);
      if (target) target.active = active;
      return structuredClone(browserMockReport.state);
    }),
  deleteEntry: (id: string, force: boolean) =>
    call<BootState>("delete_entry", { id, force }, () => {
      browserMockReport.state.entries = browserMockReport.state.entries.filter((e) => e.id !== id);
      browserMockReport.state.boot_order = browserMockReport.state.boot_order.filter(
        (x) => x !== id
      );
      return structuredClone(browserMockReport.state);
    }),
  setTimeoutSeconds: (seconds: number) =>
    call<BootState>("set_timeout_seconds", { seconds }, () => {
      browserMockReport.state.timeout_seconds = seconds;
      return structuredClone(browserMockReport.state);
    }),
  rebootToFirmware: () => call<void>("reboot_to_firmware", {}, () => undefined),
  setGrubMode: (pureSingleOs: boolean) =>
    call<GrubStatus>("set_grub_mode", { pureSingleOs }, () => {
      browserMockReport.grub = {
        available: true,
        mode: pureSingleOs ? "pure_single_os" : "dual_boot_menu",
        timeout_style: pureSingleOs ? "hidden" : "menu",
        timeout: pureSingleOs ? "0" : "10",
        disable_os_prober: pureSingleOs ? "true" : "false",
        detail: pureSingleOs ? "Pure single-OS mode" : "Dual-boot GRUB menu mode",
      };
      return structuredClone(browserMockReport.grub);
    }),
  setRtcMode: (mode: RtcMode) =>
    call<RtcStatus>("set_rtc_mode", { mode }, () => {
      browserMockReport.rtc = { supported: true, mode, detail: `Preview RTC mode: ${mode}` };
      return structuredClone(browserMockReport.rtc);
    }),
  setFastStartup: (enabled: boolean) =>
    call<FastStartupStatus>("set_fast_startup", { enabled }, () => {
      browserMockReport.fast_startup = {
        supported: true,
        enabled,
        detail: `Preview Fast Startup: ${enabled}`,
      };
      return structuredClone(browserMockReport.fast_startup);
    }),
  exportBackup: () =>
    call<BackupPayload>("export_backup", {}, () => ({
      schema_version: 1,
      created_at: new Date().toISOString(),
      host_os: browserMockReport.state.host_os,
      boot_order: [...browserMockReport.state.boot_order],
      timeout_seconds: browserMockReport.state.timeout_seconds,
      entries: structuredClone(browserMockReport.state.entries),
    })),
  saveBackupFile: (path: string) => call<BackupPayload>("save_backup_file", { path }),
  diffBackup: (payload: BackupPayload) =>
    call<BackupDiff>("diff_backup_payload", { payload }, () => ({
      missing_entries: payload.entries.filter(
        (b) => !browserMockReport.state.entries.some((c) => c.id === b.id)
      ),
      existing_entries: payload.entries.filter((b) =>
        browserMockReport.state.entries.some((c) => c.id === b.id)
      ),
      order_changed:
        JSON.stringify(payload.boot_order) !== JSON.stringify(browserMockReport.state.boot_order),
      current_order: [...browserMockReport.state.boot_order],
      backup_order: [...payload.boot_order],
    })),
  restoreBackup: (payload: BackupPayload, dryRun: boolean) =>
    call<RestoreResult>("restore_backup_payload", { payload, dryRun }, () => ({
      dry_run: dryRun,
      restored_ids: [],
      skipped_ids: payload.entries.map((e) => e.id),
      order_updated: false,
      warnings: [],
    })),
  generateSudoersRule: (user?: string) =>
    call<string>(
      "generate_sudoers_rule",
      { user: user ?? null },
      () =>
        `${user || "andy"} ALL=(root) NOPASSWD: /usr/bin/efibootmgr, /usr/sbin/efibootmgr, /usr/bin/systemctl reboot, /usr/bin/systemctl reboot --firmware-setup, /usr/bin/timedatectl set-local-rtc 0, /usr/bin/timedatectl set-local-rtc 1, /usr/sbin/update-grub\n`
    ),
  getSettings: () => call<AppSettings>("get_settings", {}, loadPreviewSettings),
  saveSettings: (newSettings: AppSettings) =>
    call<AppSettings>("save_settings", { newSettings }, () => savePreviewSettings(newSettings)),
  resetSettings: () =>
    call<AppSettings>("reset_settings", {}, () => savePreviewSettings({ ...DEFAULT_SETTINGS })),
  getAppInfo: () =>
    call<AppInfo>("get_app_info", {}, () => ({
      version: "0.1.3",
      os: "preview",
      arch: "x86_64",
      default_backup_dir: "~/.local/share/dev.bootpilot.desktop/backups",
      config_file_path: "~/.config/dev.bootpilot.desktop/settings.json",
      repo_url: "https://github.com/aimuch/BootPilot",
    })),
  getCliStatus: () =>
    call<CliStatus>("get_cli_status", {}, () => ({
      in_path: true,
      resolved_path: "/usr/bin/bootpilot",
      bundled_path: "/usr/bin/bootpilot",
      detail: "Ready at /usr/bin/bootpilot",
    })),
  installCliToPath: () =>
    call<CliStatus>("install_cli_to_path", {}, () => ({
      in_path: true,
      resolved_path: "/usr/bin/bootpilot",
      bundled_path: "/usr/bin/bootpilot",
      detail: "Ready at /usr/bin/bootpilot",
    })),
  listAutoBackups: () => call<AutoBackupItem[]>("list_auto_backups", {}, () => [...previewBackups]),
  runQuickBackup: () =>
    call<QuickBackupResult>("run_quick_backup", {}, () => {
      const name = `bootpilot-nvram-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
      const path = `~/.local/share/dev.bootpilot.desktop/backups/${name}`;
      previewBackups = [
        { name, path, size_bytes: 3560, modified_unix: Math.floor(Date.now() / 1000) },
        ...previewBackups,
      ];
      return { path, entries_count: browserMockReport.state.entries.length };
    }),
  openBackupFolder: () => call<void>("open_backup_folder", {}, () => undefined),
  openExternalUrl: (url: string) =>
    call<void>("open_external_url", { url }, () => {
      if (typeof window !== "undefined") {
        window.open(url, "_blank", "noopener,noreferrer");
      }
    }),
  relaunchElevated: () =>
    call<void>("relaunch_elevated", {}, () => {
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.delete("mock_error");
        window.history.replaceState({}, "", url.toString());
      }
    }),
  subscribeTrayEvents: async (handlers: {
    onStateChanged: (reason: string) => void;
    onTrayError: (error: StructuredError) => void;
  }): Promise<() => void> => {
    if (!isTauriRuntime()) {
      return () => undefined;
    }
    const unlisteners: UnlistenFn[] = [];
    unlisteners.push(
      await listen<string>("bootpilot://state-changed", (ev) => {
        handlers.onStateChanged(ev.payload);
      })
    );
    unlisteners.push(
      await listen<unknown>("bootpilot://tray-error", (ev) => {
        handlers.onTrayError(normalizeError(ev.payload));
      })
    );
    return () => {
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  },
};
