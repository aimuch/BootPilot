use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OsKind {
    Windows,
    Ubuntu,
    Linux,
    Refind,
    FirmwareUtility,
    Network,
    Optical,
    Usb,
    Other,
}

impl OsKind {
    /// Classify a UEFI boot entry from its label, EFI file path, or device path.
    pub fn classify(label: &str, efi_path: Option<&str>, device_path: Option<&str>) -> Self {
        let lower_label = label.to_ascii_lowercase();
        let lower_path = efi_path.unwrap_or("").to_ascii_lowercase();
        let lower_dp = device_path.unwrap_or("").to_ascii_lowercase();

        if lower_label.contains("windows") || lower_path.contains("microsoft") || lower_path.contains("bootmgfw.efi") {
            return Self::Windows;
        }
        if lower_label.contains("ubuntu") || lower_path.contains("\\ubuntu\\") || lower_path.contains("/ubuntu/") {
            return Self::Ubuntu;
        }
        if lower_label.contains("refind") || lower_path.contains("refind") {
            return Self::Refind;
        }
        if lower_label.contains("debian")
            || lower_label.contains("fedora")
            || lower_label.contains("arch")
            || lower_label.contains("linux")
            || lower_path.contains("grub")
            || lower_path.contains("shimx64.efi")
            || lower_path.contains("systemd-boot")
        {
            return Self::Linux;
        }
        if lower_label.contains("cd/dvd") || lower_label.contains("optical") || lower_dp.contains("bbs(129") {
            return Self::Optical;
        }
        if lower_label.contains("removable") || lower_label.contains("usb") || lower_dp.contains("bbs(130") {
            return Self::Usb;
        }
        if lower_label.contains("network") || lower_label.contains("pxe") || lower_dp.contains("bbs(131") {
            return Self::Network;
        }
        if lower_label.contains("uefi") || lower_label.contains("setup") || lower_label.contains("shell") {
            return Self::FirmwareUtility;
        }
        Self::Other
    }

    pub fn is_os(&self) -> bool {
        matches!(self, Self::Windows | Self::Ubuntu | Self::Linux | Self::Refind)
    }

    pub fn display_name(&self) -> &'static str {
        match self {
            Self::Windows => "Windows",
            Self::Ubuntu => "Ubuntu",
            Self::Linux => "Linux",
            Self::Refind => "rEFInd",
            Self::FirmwareUtility => "UEFI Utility",
            Self::Network => "Network",
            Self::Optical => "Optical",
            Self::Usb => "USB / Removable",
            Self::Other => "Other",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HealthStatus {
    Healthy,
    OrphanedPartition,
    MissingEfiFile,
    Unverified,
    HardwareDevice,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BootEntry {
    /// 4-character uppercase hex ID, e.g. "0000", "0003".
    pub id: String,
    pub label: String,
    pub os_kind: OsKind,
    pub active: bool,
    pub partition_uuid: Option<String>,
    pub partition_number: Option<u32>,
    pub efi_path: Option<String>,
    pub raw_device_path: Option<String>,
    pub raw_load_option_b64: Option<String>,
    pub health: HealthStatus,
    pub health_detail: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BootState {
    pub backend_name: String,
    pub host_os: String,
    pub is_mock: bool,
    pub boot_current: Option<String>,
    pub boot_next: Option<String>,
    pub boot_order: Vec<String>,
    pub timeout_seconds: Option<u16>,
    pub firmware_reboot_supported: bool,
    pub entries: Vec<BootEntry>,
}

impl BootState {
    pub fn default_boot_id(&self) -> Option<&str> {
        self.boot_order.first().map(String::as_str)
    }

    pub fn find_entry(&self, id: &str) -> Option<&BootEntry> {
        let normalized = id.trim().to_ascii_uppercase();
        self.entries.iter().find(|e| e.id == normalized)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GrubMode {
    PureSingleOs,
    DualBootMenu,
    Custom,
    NotApplicable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GrubStatus {
    pub available: bool,
    pub mode: GrubMode,
    pub timeout_style: Option<String>,
    pub timeout: Option<String>,
    pub disable_os_prober: Option<String>,
    pub detail: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RtcMode {
    Utc,
    LocalTime,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RtcStatus {
    pub supported: bool,
    pub mode: RtcMode,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FastStartupStatus {
    pub supported: bool,
    pub enabled: Option<bool>,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrivilegeStatus {
    pub host_os: String,
    pub is_elevated: bool,
    pub passwordless_configured: bool,
    pub current_user: Option<String>,
    pub detail: String,
    pub setup_hint: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiagnosticReport {
    pub state: BootState,
    pub healthy_count: usize,
    pub orphaned_count: usize,
    pub missing_efi_count: usize,
    pub issues: Vec<String>,
    pub grub: GrubStatus,
    pub rtc: RtcStatus,
    pub fast_startup: FastStartupStatus,
    pub privilege: PrivilegeStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupPayload {
    pub schema_version: u32,
    pub created_at: String,
    pub host_os: String,
    pub boot_order: Vec<String>,
    pub timeout_seconds: Option<u16>,
    pub entries: Vec<BootEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BackupDiff {
    pub missing_entries: Vec<BootEntry>,
    pub existing_entries: Vec<BootEntry>,
    pub order_changed: bool,
    pub current_order: Vec<String>,
    pub backup_order: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RestoreResult {
    pub dry_run: bool,
    pub restored_ids: Vec<String>,
    pub skipped_ids: Vec<String>,
    pub order_updated: bool,
    pub warnings: Vec<String>,
}

#[derive(Debug, Error)]
pub enum OsBootError {
    #[error("Invalid boot entry ID '{0}' (expected 4 hex digits like 0003)")]
    InvalidBootId(String),

    #[error("Boot entry '{0}' was not found")]
    EntryNotFound(String),

    #[error("Ambiguous target '{0}' matched multiple entries: {1}")]
    AmbiguousTarget(String, String),

    #[error("Refusing to delete active BootCurrent entry '{0}' without force=true")]
    CannotDeleteCurrent(String),

    #[error("Elevation required: {0}")]
    ElevationRequired(String),

    #[error("Unsupported on this platform: {0}")]
    Unsupported(String),

    #[error("Command '{cmd}' failed: {message}")]
    CommandFailed { cmd: String, message: String },

    #[error("Parse error: {0}")]
    ParseError(String),

    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, OsBootError>;
