export type OsKind =
  | "windows"
  | "ubuntu"
  | "linux"
  | "refind"
  | "firmware_utility"
  | "network"
  | "optical"
  | "usb"
  | "other";

export type HealthStatus =
  | "healthy"
  | "orphaned_partition"
  | "missing_efi_file"
  | "unverified"
  | "hardware_device";

export interface BootEntry {
  id: string;
  label: string;
  os_kind: OsKind;
  active: boolean;
  partition_uuid: string | null;
  partition_number: number | null;
  efi_path: string | null;
  raw_device_path: string | null;
  raw_load_option_b64: string | null;
  health: HealthStatus;
  health_detail: string | null;
}

export interface BootState {
  backend_name: string;
  host_os: string;
  is_mock: boolean;
  boot_current: string | null;
  boot_next: string | null;
  boot_order: string[];
  timeout_seconds: number | null;
  firmware_reboot_supported: boolean;
  entries: BootEntry[];
}

export type GrubMode = "pure_single_os" | "dual_boot_menu" | "custom" | "not_applicable";

export interface GrubStatus {
  available: boolean;
  mode: GrubMode;
  timeout_style: string | null;
  timeout: string | null;
  disable_os_prober: string | null;
  detail: string;
}

export type RtcMode = "utc" | "local_time" | "unknown";

export interface RtcStatus {
  supported: boolean;
  mode: RtcMode;
  detail: string;
}

export interface FastStartupStatus {
  supported: boolean;
  enabled: boolean | null;
  detail: string;
}

export interface PrivilegeStatus {
  host_os: string;
  is_elevated: boolean;
  passwordless_configured: boolean;
  current_user: string | null;
  detail: string;
  setup_hint: string | null;
}

export interface DiagnosticReport {
  state: BootState;
  healthy_count: number;
  orphaned_count: number;
  missing_efi_count: number;
  issues: string[];
  grub: GrubStatus;
  rtc: RtcStatus;
  fast_startup: FastStartupStatus;
  privilege: PrivilegeStatus;
}

export interface BackupPayload {
  schema_version: number;
  created_at: string;
  host_os: string;
  boot_order: string[];
  timeout_seconds: number | null;
  entries: BootEntry[];
}

export interface BackupDiff {
  missing_entries: BootEntry[];
  existing_entries: BootEntry[];
  order_changed: boolean;
  current_order: string[];
  backup_order: string[];
}

export interface RestoreResult {
  dry_run: boolean;
  restored_ids: string[];
  skipped_ids: string[];
  order_updated: boolean;
  warnings: string[];
}

export type NavTab = "quick" | "order" | "tools" | "backup";
