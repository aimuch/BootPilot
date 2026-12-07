use crate::backup::{diff_backup, validate_boot_id};
use crate::model::{
    BackupPayload, BootEntry, BootState, DiagnosticReport, FastStartupStatus, GrubMode, GrubStatus,
    HealthStatus, OsBootError, OsKind, PrivilegeStatus, RestoreResult, Result, RtcMode, RtcStatus,
};
use crate::parse::grub::{apply_grub_mode, parse_grub_config};
use crate::BootBackend;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MockState {
    pub boot_state: BootState,
    pub grub_content: String,
    pub rtc_mode: RtcMode,
    pub fast_startup_enabled: bool,
}

impl Default for MockState {
    fn default() -> Self {
        Self {
            boot_state: BootState {
                backend_name: "mock".to_string(),
                host_os: std::env::consts::OS.to_string(),
                is_mock: true,
                boot_current: Some("0000".to_string()),
                boot_next: None,
                boot_order: vec![
                    "0000".to_string(),
                    "0003".to_string(),
                    "0001".to_string(),
                    "0002".to_string(),
                    "0004".to_string(),
                ],
                timeout_seconds: Some(1),
                firmware_reboot_supported: true,
                entries: vec![
                    BootEntry {
                        id: "0000".to_string(),
                        label: "Ubuntu".to_string(),
                        os_kind: OsKind::Ubuntu,
                        active: true,
                        partition_uuid: Some("1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb".to_string()),
                        partition_number: Some(1),
                        efi_path: Some("\\EFI\\UBUNTU\\SHIMX64.EFI".to_string()),
                        raw_device_path: Some(
                            "HD(1,GPT,1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb,0x800,0x100000)/File(\\EFI\\UBUNTU\\SHIMX64.EFI)"
                                .to_string(),
                        ),
                        raw_load_option_b64: None,
                        health: HealthStatus::Healthy,
                        health_detail: Some("Mock ESP verified (/dev/nvme4n1p1)".to_string()),
                    },
                    BootEntry {
                        id: "0003".to_string(),
                        label: "Windows Boot Manager".to_string(),
                        os_kind: OsKind::Windows,
                        active: true,
                        partition_uuid: Some("e160335d-6994-4431-8561-48c7f9016b61".to_string()),
                        partition_number: Some(1),
                        efi_path: Some("\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI".to_string()),
                        raw_device_path: Some(
                            "HD(1,GPT,e160335d-6994-4431-8561-48c7f9016b61,0x800,0x32000)/File(\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI)"
                                .to_string(),
                        ),
                        raw_load_option_b64: None,
                        health: HealthStatus::Healthy,
                        health_detail: Some("Mock ESP verified (/dev/nvme1n1p1)".to_string()),
                    },
                    BootEntry {
                        id: "0001".to_string(),
                        label: "UEFI:CD/DVD Drive".to_string(),
                        os_kind: OsKind::Optical,
                        active: true,
                        partition_uuid: None,
                        partition_number: None,
                        efi_path: None,
                        raw_device_path: Some("BBS(129,,0x0)".to_string()),
                        raw_load_option_b64: None,
                        health: HealthStatus::HardwareDevice,
                        health_detail: None,
                    },
                    BootEntry {
                        id: "0002".to_string(),
                        label: "UEFI:Removable Device".to_string(),
                        os_kind: OsKind::Usb,
                        active: true,
                        partition_uuid: None,
                        partition_number: None,
                        efi_path: None,
                        raw_device_path: Some("BBS(130,,0x0)".to_string()),
                        raw_load_option_b64: None,
                        health: HealthStatus::HardwareDevice,
                        health_detail: None,
                    },
                    BootEntry {
                        id: "0004".to_string(),
                        label: "UEFI:Network Device".to_string(),
                        os_kind: OsKind::Network,
                        active: true,
                        partition_uuid: None,
                        partition_number: None,
                        efi_path: None,
                        raw_device_path: Some("BBS(131,,0x0)".to_string()),
                        raw_load_option_b64: None,
                        health: HealthStatus::HardwareDevice,
                        health_detail: None,
                    },
                ],
            },
            grub_content: concat!(
                "GRUB_DEFAULT=0\n",
                "GRUB_TIMEOUT_STYLE=hidden\n",
                "GRUB_TIMEOUT=0\n",
                "#GRUB_DISABLE_OS_PROBER=false\n",
            )
            .to_string(),
            rtc_mode: RtcMode::Utc,
            fast_startup_enabled: false,
        }
    }
}

pub struct MockBackend {
    state: Mutex<MockState>,
    state_file: Option<PathBuf>,
}

impl Default for MockBackend {
    fn default() -> Self {
        Self::new(None)
    }
}

impl MockBackend {
    pub fn new(state_file: Option<PathBuf>) -> Self {
        let initial = match &state_file {
            Some(path) if path.exists() => std::fs::read_to_string(path)
                .ok()
                .and_then(|s| serde_json::from_str::<MockState>(&s).ok())
                .unwrap_or_default(),
            _ => MockState::default(),
        };
        Self {
            state: Mutex::new(initial),
            state_file,
        }
    }

    pub fn with_state(state: MockState) -> Self {
        Self {
            state: Mutex::new(state),
            state_file: None,
        }
    }

    pub fn from_env() -> Self {
        let path = std::env::var("BOOTPILOT_MOCK_STATE")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from);
        Self::new(path)
    }

    fn persist(&self, guard: &MockState) -> Result<()> {
        if let Some(path) = &self.state_file {
            if let Some(parent) = path.parent() {
                if !parent.as_os_str().is_empty() {
                    std::fs::create_dir_all(parent)?;
                }
            }
            let json = serde_json::to_string_pretty(guard)?;
            std::fs::write(path, json)?;
        }
        Ok(())
    }
}

impl BootBackend for MockBackend {
    fn backend_name(&self) -> &'static str {
        "mock"
    }

    fn read_state(&self) -> Result<BootState> {
        let guard = self.state.lock().expect("mock state mutex poisoned");
        Ok(guard.boot_state.clone())
    }

    fn set_boot_next(&self, id: &str) -> Result<()> {
        let norm = validate_boot_id(id)?;
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        if !guard.boot_state.entries.iter().any(|e| e.id == norm) {
            return Err(OsBootError::EntryNotFound(norm));
        }
        guard.boot_state.boot_next = Some(norm);
        self.persist(&guard)
    }

    fn clear_boot_next(&self) -> Result<()> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        guard.boot_state.boot_next = None;
        self.persist(&guard)
    }

    fn set_boot_order(&self, ids: &[String]) -> Result<()> {
        let mut norm_ids = Vec::with_capacity(ids.len());
        for raw in ids {
            let norm = validate_boot_id(raw)?;
            if !norm_ids.contains(&norm) {
                norm_ids.push(norm);
            }
        }
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        for id in &norm_ids {
            if !guard.boot_state.entries.iter().any(|e| &e.id == id) {
                return Err(OsBootError::EntryNotFound(id.clone()));
            }
        }
        guard.boot_state.boot_order = norm_ids;
        self.persist(&guard)
    }

    fn set_entry_active(&self, id: &str, active: bool) -> Result<()> {
        let norm = validate_boot_id(id)?;
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        let entry = guard
            .boot_state
            .entries
            .iter_mut()
            .find(|e| e.id == norm)
            .ok_or(OsBootError::EntryNotFound(norm))?;
        entry.active = active;
        self.persist(&guard)
    }

    fn delete_entry(&self, id: &str, force: bool) -> Result<()> {
        let norm = validate_boot_id(id)?;
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        if !force && guard.boot_state.boot_current.as_deref() == Some(norm.as_str()) {
            return Err(OsBootError::CannotDeleteCurrent(norm));
        }
        let prev_len = guard.boot_state.entries.len();
        guard.boot_state.entries.retain(|e| e.id != norm);
        if guard.boot_state.entries.len() == prev_len {
            return Err(OsBootError::EntryNotFound(norm));
        }
        guard.boot_state.boot_order.retain(|item| item != &norm);
        if guard.boot_state.boot_next.as_deref() == Some(norm.as_str()) {
            guard.boot_state.boot_next = None;
        }
        self.persist(&guard)
    }

    fn set_timeout(&self, seconds: u16) -> Result<()> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        guard.boot_state.timeout_seconds = Some(seconds);
        self.persist(&guard)
    }

    fn reboot_now(&self) -> Result<()> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        let next = guard
            .boot_state
            .boot_next
            .take()
            .or_else(|| guard.boot_state.boot_order.first().cloned());
        if let Some(target) = next {
            guard.boot_state.boot_current = Some(target);
        }
        self.persist(&guard)
    }

    fn reboot_to_firmware(&self) -> Result<()> {
        Ok(())
    }

    fn restore_backup(&self, payload: &BackupPayload, dry_run: bool) -> Result<RestoreResult> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        let diff = diff_backup(&guard.boot_state, payload);
        let restored_ids: Vec<String> = diff.missing_entries.iter().map(|e| e.id.clone()).collect();
        let skipped_ids: Vec<String> = diff.existing_entries.iter().map(|e| e.id.clone()).collect();

        if !dry_run {
            for missing in diff.missing_entries {
                guard.boot_state.entries.push(missing);
            }
            if diff.order_changed {
                let valid_ids: Vec<String> = payload
                    .boot_order
                    .iter()
                    .filter(|id| guard.boot_state.entries.iter().any(|e| &e.id == *id))
                    .cloned()
                    .collect();
                guard.boot_state.boot_order = valid_ids;
            }
            self.persist(&guard)?;
        }

        Ok(RestoreResult {
            dry_run,
            restored_ids,
            skipped_ids,
            order_updated: diff.order_changed,
            warnings: Vec::new(),
        })
    }

    fn diagnose(&self) -> Result<DiagnosticReport> {
        let guard = self.state.lock().expect("mock state mutex poisoned");
        let state = guard.boot_state.clone();
        let mut healthy_count = 0usize;
        let mut orphaned_count = 0usize;
        let mut missing_efi_count = 0usize;
        let mut issues = Vec::new();

        for entry in &state.entries {
            match entry.health {
                HealthStatus::Healthy => healthy_count += 1,
                HealthStatus::OrphanedPartition => {
                    orphaned_count += 1;
                    issues.push(format!(
                        "Boot{} ({}) references missing partition {:?}",
                        entry.id, entry.label, entry.partition_uuid
                    ));
                }
                HealthStatus::MissingEfiFile => {
                    missing_efi_count += 1;
                    issues.push(format!(
                        "Boot{} ({}) references missing EFI binary {:?}",
                        entry.id, entry.label, entry.efi_path
                    ));
                }
                HealthStatus::Unverified | HealthStatus::HardwareDevice => {}
            }
        }

        let grub = parse_grub_config(&guard.grub_content);
        if grub.mode != GrubMode::PureSingleOs {
            issues.push("GRUB is not in Pure Single-OS mode (os-prober may still run on update-grub)".to_string());
        }

        Ok(DiagnosticReport {
            state,
            healthy_count,
            orphaned_count,
            missing_efi_count,
            issues,
            grub,
            rtc: RtcStatus {
                supported: true,
                mode: guard.rtc_mode,
                detail: format!("Mock RTC mode: {:?}", guard.rtc_mode),
            },
            fast_startup: FastStartupStatus {
                supported: true,
                enabled: Some(guard.fast_startup_enabled),
                detail: if guard.fast_startup_enabled {
                    "Fast Startup enabled (simulated warning for shared NTFS volumes)".to_string()
                } else {
                    "Fast Startup disabled (safe for dual-boot shared NTFS volumes)".to_string()
                },
            },
            privilege: PrivilegeStatus {
                host_os: std::env::consts::OS.to_string(),
                is_elevated: true,
                passwordless_configured: true,
                current_user: std::env::var("USER").ok(),
                detail: "Running in Mock preview mode (no hardware NVRAM modified)".to_string(),
                setup_hint: None,
            },
        })
    }

    fn get_grub_status(&self) -> Result<GrubStatus> {
        let guard = self.state.lock().expect("mock state mutex poisoned");
        Ok(parse_grub_config(&guard.grub_content))
    }

    fn set_grub_mode(&self, pure_single_os: bool) -> Result<GrubStatus> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        guard.grub_content = apply_grub_mode(&guard.grub_content, pure_single_os);
        let status = parse_grub_config(&guard.grub_content);
        self.persist(&guard)?;
        Ok(status)
    }

    fn get_rtc_status(&self) -> Result<RtcStatus> {
        let guard = self.state.lock().expect("mock state mutex poisoned");
        Ok(RtcStatus {
            supported: true,
            mode: guard.rtc_mode,
            detail: format!("Mock RTC mode: {:?}", guard.rtc_mode),
        })
    }

    fn set_rtc_mode(&self, mode: RtcMode) -> Result<RtcStatus> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        guard.rtc_mode = mode;
        self.persist(&guard)?;
        Ok(RtcStatus {
            supported: true,
            mode,
            detail: format!("Mock RTC mode updated to {:?}", mode),
        })
    }

    fn get_fast_startup_status(&self) -> Result<FastStartupStatus> {
        let guard = self.state.lock().expect("mock state mutex poisoned");
        Ok(FastStartupStatus {
            supported: true,
            enabled: Some(guard.fast_startup_enabled),
            detail: format!("Mock Fast Startup enabled={}", guard.fast_startup_enabled),
        })
    }

    fn set_fast_startup(&self, enabled: bool) -> Result<FastStartupStatus> {
        let mut guard = self.state.lock().expect("mock state mutex poisoned");
        guard.fast_startup_enabled = enabled;
        self.persist(&guard)?;
        Ok(FastStartupStatus {
            supported: true,
            enabled: Some(enabled),
            detail: format!("Mock Fast Startup set to enabled={}", enabled),
        })
    }

    fn get_privilege_status(&self) -> Result<PrivilegeStatus> {
        Ok(PrivilegeStatus {
            host_os: std::env::consts::OS.to_string(),
            is_elevated: true,
            passwordless_configured: true,
            current_user: std::env::var("USER").ok(),
            detail: "Mock backend active (safe sandbox simulation)".to_string(),
            setup_hint: Some("On Ubuntu, run: sudo bootpilot install-sudoers --apply".to_string()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backup::create_backup;

    #[test]
    fn mock_reboot_consumes_boot_next_and_protects_boot_current() {
        let mock = MockBackend::new(None);
        let initial = mock.read_state().unwrap();
        assert_eq!(initial.boot_current.as_deref(), Some("0000"));
        assert!(mock.delete_entry("0000", false).is_err());

        mock.set_boot_next("0003").unwrap();
        assert_eq!(mock.read_state().unwrap().boot_next.as_deref(), Some("0003"));

        mock.reboot_now().unwrap();
        let after_win = mock.read_state().unwrap();
        assert_eq!(after_win.boot_current.as_deref(), Some("0003"));
        assert_eq!(after_win.boot_next, None);

        // Next reboot returns to BootOrder[0] (0000)
        mock.reboot_now().unwrap();
        assert_eq!(mock.read_state().unwrap().boot_current.as_deref(), Some("0000"));

        // Backup & restore roundtrip
        let backup = create_backup(&mock.read_state().unwrap());
        mock.delete_entry("0003", false).unwrap();
        assert!(mock.read_state().unwrap().find_entry("0003").is_none());
        let dry = mock.restore_backup(&backup, true).unwrap();
        assert_eq!(dry.restored_ids, vec!["0003"]);
        assert!(mock.read_state().unwrap().find_entry("0003").is_none());
        let applied = mock.restore_backup(&backup, false).unwrap();
        assert_eq!(applied.restored_ids, vec!["0003"]);
        assert!(mock.read_state().unwrap().find_entry("0003").is_some());
    }

    #[test]
    fn mock_default_and_with_state_constructors_work() {
        let def = MockBackend::default();
        assert_eq!(def.read_state().unwrap().boot_current.as_deref(), Some("0000"));

        let mut custom = MockState::default();
        custom.boot_state.timeout_seconds = Some(7);
        let backend = MockBackend::with_state(custom);
        assert_eq!(backend.read_state().unwrap().timeout_seconds, Some(7));
    }
}
