pub mod backup;
pub mod efi_binary;
pub mod model;
pub mod parse;
pub mod platform;

pub use model::*;

use std::sync::Arc;

pub trait BootBackend: Send + Sync {
    fn backend_name(&self) -> &'static str;
    fn read_state(&self) -> Result<BootState>;
    fn set_boot_next(&self, id: &str) -> Result<()>;
    fn clear_boot_next(&self) -> Result<()>;
    fn set_boot_order(&self, ids: &[String]) -> Result<()>;
    fn set_entry_active(&self, id: &str, active: bool) -> Result<()>;
    fn delete_entry(&self, id: &str, force: bool) -> Result<()>;
    fn set_timeout(&self, seconds: u16) -> Result<()>;
    fn reboot_now(&self) -> Result<()>;
    fn reboot_to_firmware(&self) -> Result<()>;
    fn restore_backup(&self, payload: &BackupPayload, dry_run: bool) -> Result<RestoreResult>;
    fn diagnose(&self) -> Result<DiagnosticReport>;
    fn get_grub_status(&self) -> Result<GrubStatus>;
    fn set_grub_mode(&self, pure_single_os: bool) -> Result<GrubStatus>;
    fn get_rtc_status(&self) -> Result<RtcStatus>;
    fn set_rtc_mode(&self, mode: RtcMode) -> Result<RtcStatus>;
    fn get_fast_startup_status(&self) -> Result<FastStartupStatus>;
    fn set_fast_startup(&self, enabled: bool) -> Result<FastStartupStatus>;
    fn get_privilege_status(&self) -> Result<PrivilegeStatus>;
}

/// Create the platform-appropriate backend.
/// Uses `MockBackend` when `BOOTPILOT_MOCK=1` or on non-Linux/Windows platforms (e.g. macOS dev/preview).
pub fn create_backend() -> Arc<dyn BootBackend> {
    if std::env::var("BOOTPILOT_MOCK").ok().as_deref() == Some("1") {
        return Arc::new(platform::mock::MockBackend::from_env());
    }

    #[cfg(target_os = "linux")]
    {
        Arc::new(platform::linux::LinuxBackend::new())
    }

    #[cfg(target_os = "windows")]
    {
        Arc::new(platform::windows::WindowsBackend::new())
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        Arc::new(platform::mock::MockBackend::from_env())
    }
}
