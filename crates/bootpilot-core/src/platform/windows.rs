use crate::backup::validate_boot_id;
use crate::model::{
    BackupPayload, BootState, DiagnosticReport, FastStartupStatus, GrubMode, GrubStatus,
    OsBootError, PrivilegeStatus, RestoreResult, Result, RtcMode, RtcStatus,
};
use crate::BootBackend;

/// Format a 16-bit boot ID as `BootXXXX`.
pub fn format_boot_var_name(id: &str) -> Result<String> {
    let norm = validate_boot_id(id)?;
    Ok(format!("Boot{norm}"))
}

/// Parse little-endian `u16` pairs from UEFI `BootOrder` raw bytes into `["0000", "0003", ...]`.
pub fn parse_boot_order_bytes(bytes: &[u8]) -> Result<Vec<String>> {
    if !bytes.len().is_multiple_of(2) {
        return Err(OsBootError::ParseError(format!(
            "BootOrder byte length {} is not a multiple of 2",
            bytes.len()
        )));
    }
    Ok(bytes
        .as_chunks::<2>()
        .0
        .iter()
        .map(|c| format!("{:04X}", u16::from_le_bytes([c[0], c[1]])))
        .collect())
}

/// Encode `["0000", "0003"]` into little-endian `u16` UEFI `BootOrder` bytes.
pub fn encode_boot_order_bytes(ids: &[String]) -> Result<Vec<u8>> {
    let mut out = Vec::with_capacity(ids.len() * 2);
    for id in ids {
        let norm = validate_boot_id(id)?;
        let val = u16::from_str_radix(&norm, 16)
            .map_err(|_| OsBootError::InvalidBootId(id.clone()))?;
        out.extend_from_slice(&val.to_le_bytes());
    }
    Ok(out)
}

/// Parse a 4-byte little-endian Windows Registry `REG_DWORD` value.
pub fn parse_reg_dword(bytes: &[u8]) -> Option<u32> {
    if bytes.len() < 4 {
        return None;
    }
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

pub struct WindowsBackend;

impl WindowsBackend {
    pub fn new() -> Self {
        Self
    }
}

impl Default for WindowsBackend {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "windows")]
mod win_impl {
    use super::*;
    use crate::backup::diff_backup;
    use crate::efi_binary::{parse_load_option, set_load_option_active};
    use crate::model::{BootEntry, HealthStatus, OsKind};
    use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
    use std::collections::BTreeSet;
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::process::Command;
    use windows_sys::Win32::Foundation::{
        CloseHandle, GetLastError, ERROR_ENVVAR_NOT_FOUND, ERROR_INSUFFICIENT_BUFFER,
        ERROR_INVALID_FUNCTION, ERROR_NOT_ALL_ASSIGNED, ERROR_PRIVILEGE_NOT_HELD, ERROR_SUCCESS,
        HANDLE, LUID,
    };
    use windows_sys::Win32::Security::{
        AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED,
        TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY, HKEY_LOCAL_MACHINE,
        KEY_READ, KEY_WRITE, REG_DWORD,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    use windows_sys::Win32::System::WindowsProgramming::{
        GetFirmwareEnvironmentVariableExW, SetFirmwareEnvironmentVariableExW,
    };

    const EFI_GLOBAL_GUID_W: &str = "{8BE4DF61-93CA-11D2-AA0D-00E098032B8C}";
    const EFI_ATTR_NV_BS_RT: u32 = 0x0000_0007;

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn enable_system_environment_privilege() -> Result<()> {
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut token) == 0 {
                return Err(OsBootError::ElevationRequired(
                    "Unable to open process token; run BootPilot as Administrator.".to_string(),
                ));
            }
            let priv_name = to_wide("SeSystemEnvironmentPrivilege");
            let mut luid = LUID {
                LowPart: 0,
                HighPart: 0,
            };
            if LookupPrivilegeValueW(std::ptr::null(), priv_name.as_ptr(), &mut luid) == 0 {
                CloseHandle(token);
                return Err(OsBootError::ElevationRequired(
                    "LookupPrivilegeValueW(SeSystemEnvironmentPrivilege) failed.".to_string(),
                ));
            }
            let tp = TOKEN_PRIVILEGES {
                PrivilegeCount: 1,
                Privileges: [LUID_AND_ATTRIBUTES {
                    Luid: luid,
                    Attributes: SE_PRIVILEGE_ENABLED,
                }],
            };
            let adjusted = AdjustTokenPrivileges(
                token,
                0,
                &tp,
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            );
            let err = GetLastError();
            CloseHandle(token);
            if adjusted == 0
                || err == ERROR_NOT_ALL_ASSIGNED
                || err == ERROR_PRIVILEGE_NOT_HELD
            {
                return Err(OsBootError::ElevationRequired(
                    "Administrator privilege (SeSystemEnvironmentPrivilege) required to access UEFI NVRAM."
                        .to_string(),
                ));
            }
            if err != ERROR_SUCCESS {
                return Err(OsBootError::CommandFailed {
                    cmd: "AdjustTokenPrivileges(SeSystemEnvironmentPrivilege)".to_string(),
                    message: format!("Win32 error {err}"),
                });
            }
        }
        Ok(())
    }

    fn get_uefi_var(name: &str) -> Result<Option<(Vec<u8>, u32)>> {
        enable_system_environment_privilege()?;
        let name_w = to_wide(name);
        let guid_w = to_wide(EFI_GLOBAL_GUID_W);
        let mut buf = vec![0u8; 4096];
        let mut attrs: u32 = 0;

        loop {
            let written = unsafe {
                GetFirmwareEnvironmentVariableExW(
                    name_w.as_ptr(),
                    guid_w.as_ptr(),
                    buf.as_mut_ptr() as *mut _,
                    buf.len() as u32,
                    &mut attrs,
                )
            };
            if written > 0 {
                buf.truncate(written as usize);
                return Ok(Some((buf, attrs)));
            }
            let err = unsafe { GetLastError() };
            if err == ERROR_ENVVAR_NOT_FOUND {
                return Ok(None);
            }
            if err == ERROR_INSUFFICIENT_BUFFER && buf.len() < 65536 {
                buf.resize(buf.len() * 2, 0);
                continue;
            }
            if err == ERROR_INVALID_FUNCTION {
                return Err(OsBootError::Unsupported(
                    "UEFI firmware variables are not supported on this machine (Legacy BIOS mode)."
                        .to_string(),
                ));
            }
            if err == ERROR_PRIVILEGE_NOT_HELD {
                return Err(OsBootError::ElevationRequired(
                    "Administrator privilege required to read UEFI variables.".to_string(),
                ));
            }
            return Err(OsBootError::CommandFailed {
                cmd: format!("GetFirmwareEnvironmentVariableExW({name})"),
                message: format!("Win32 error {err}"),
            });
        }
    }

    fn set_uefi_var(name: &str, data: &[u8], attrs: u32) -> Result<()> {
        enable_system_environment_privilege()?;
        let name_w = to_wide(name);
        let guid_w = to_wide(EFI_GLOBAL_GUID_W);
        let ok = unsafe {
            SetFirmwareEnvironmentVariableExW(
                name_w.as_ptr(),
                guid_w.as_ptr(),
                if data.is_empty() {
                    std::ptr::null()
                } else {
                    data.as_ptr() as *const _
                },
                data.len() as u32,
                attrs,
            )
        };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            if err == ERROR_INVALID_FUNCTION {
                return Err(OsBootError::Unsupported(
                    "UEFI firmware variables are not supported on this machine (Legacy BIOS mode)."
                        .to_string(),
                ));
            }
            if err == ERROR_PRIVILEGE_NOT_HELD {
                return Err(OsBootError::ElevationRequired(
                    "Administrator privilege required to modify UEFI variables.".to_string(),
                ));
            }
            return Err(OsBootError::CommandFailed {
                cmd: format!("SetFirmwareEnvironmentVariableExW({name})"),
                message: format!("Win32 error {err}"),
            });
        }
        Ok(())
    }

    fn read_reg_dword(subkey: &str, value: &str) -> Option<u32> {
        unsafe {
            let sub_w = to_wide(subkey);
            let val_w = to_wide(value);
            let mut hkey: HKEY = std::ptr::null_mut();
            if RegOpenKeyExW(HKEY_LOCAL_MACHINE, sub_w.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
                return None;
            }
            let mut data = [0u8; 4];
            let mut size = 4u32;
            let mut kind = 0u32;
            let status = RegQueryValueExW(
                hkey,
                val_w.as_ptr(),
                std::ptr::null(),
                &mut kind,
                data.as_mut_ptr(),
                &mut size,
            );
            RegCloseKey(hkey);
            if status == 0 && kind == REG_DWORD {
                parse_reg_dword(&data)
            } else {
                None
            }
        }
    }

    fn write_reg_dword(subkey: &str, value: &str, dword: u32) -> Result<()> {
        unsafe {
            let sub_w = to_wide(subkey);
            let val_w = to_wide(value);
            let mut hkey: HKEY = std::ptr::null_mut();
            let open_err = RegOpenKeyExW(HKEY_LOCAL_MACHINE, sub_w.as_ptr(), 0, KEY_WRITE, &mut hkey);
            if open_err != 0 {
                return Err(OsBootError::ElevationRequired(format!(
                    "Failed to open HKLM\\{subkey} for writing (error {open_err}). Run as Administrator."
                )));
            }
            let bytes = dword.to_le_bytes();
            let set_err = RegSetValueExW(hkey, val_w.as_ptr(), 0, REG_DWORD, bytes.as_ptr(), 4);
            RegCloseKey(hkey);
            if set_err != 0 {
                return Err(OsBootError::CommandFailed {
                    cmd: format!("RegSetValueExW({subkey}\\{value})"),
                    message: format!("Win32 error {set_err}"),
                });
            }
        }
        Ok(())
    }

    impl BootBackend for WindowsBackend {
        fn backend_name(&self) -> &'static str {
            "windows-uefi"
        }

        fn read_state(&self) -> Result<BootState> {
            let boot_current = get_uefi_var("BootCurrent")?.and_then(|(b, _)| {
                if b.len() >= 2 {
                    Some(format!("{:04X}", u16::from_le_bytes([b[0], b[1]])))
                } else {
                    None
                }
            });
            let boot_next = get_uefi_var("BootNext")?.and_then(|(b, _)| {
                if b.len() >= 2 {
                    Some(format!("{:04X}", u16::from_le_bytes([b[0], b[1]])))
                } else {
                    None
                }
            });
            let timeout_seconds = get_uefi_var("Timeout")?.and_then(|(b, _)| {
                if b.len() >= 2 {
                    Some(u16::from_le_bytes([b[0], b[1]]))
                } else {
                    None
                }
            });
            let boot_order = match get_uefi_var("BootOrder")? {
                Some((b, _)) => parse_boot_order_bytes(&b)?,
                None => Vec::new(),
            };
            let firmware_reboot_supported = get_uefi_var("OsIndicationsSupported")?
                .map(|(b, _)| !b.is_empty() && (b[0] & 0x01) != 0)
                .unwrap_or(false);

            let mut candidate_ids: BTreeSet<String> = boot_order.iter().cloned().collect();
            if let Some(id) = &boot_current {
                candidate_ids.insert(id.clone());
            }
            if let Some(id) = &boot_next {
                candidate_ids.insert(id.clone());
            }
            for idx in 0u16..=0x003F {
                candidate_ids.insert(format!("{idx:04X}"));
            }

            let mut entries = Vec::new();
            for id in candidate_ids {
                let var_name = format!("Boot{id}");
                if let Some((raw, _)) = get_uefi_var(&var_name)? {
                    if let Ok(parsed) = parse_load_option(&raw) {
                        let os_kind = OsKind::classify(
                            &parsed.description,
                            parsed.efi_path.as_deref(),
                            parsed.device_path_summary.as_deref(),
                        );
                        let health = if matches!(os_kind, OsKind::Optical | OsKind::Usb | OsKind::Network) {
                            HealthStatus::HardwareDevice
                        } else {
                            HealthStatus::Unverified
                        };
                        entries.push(BootEntry {
                            id,
                            label: parsed.description,
                            os_kind,
                            active: parsed.active,
                            partition_uuid: parsed.partition_uuid,
                            partition_number: parsed.partition_number,
                            efi_path: parsed.efi_path,
                            raw_device_path: parsed.device_path_summary,
                            raw_load_option_b64: Some(BASE64.encode(&raw)),
                            health,
                            health_detail: None,
                        });
                    }
                }
            }

            Ok(BootState {
                backend_name: self.backend_name().to_string(),
                host_os: "windows".to_string(),
                is_mock: false,
                boot_current,
                boot_next,
                boot_order,
                timeout_seconds,
                firmware_reboot_supported,
                entries,
            })
        }

        fn set_boot_next(&self, id: &str) -> Result<()> {
            let norm = validate_boot_id(id)?;
            let val = u16::from_str_radix(&norm, 16).map_err(|_| OsBootError::InvalidBootId(norm.clone()))?;
            set_uefi_var("BootNext", &val.to_le_bytes(), EFI_ATTR_NV_BS_RT)
        }

        fn clear_boot_next(&self) -> Result<()> {
            match set_uefi_var("BootNext", &[], EFI_ATTR_NV_BS_RT) {
                Ok(()) => Ok(()),
                Err(OsBootError::CommandFailed { message, .. }) if message.contains("203") => Ok(()),
                Err(e) => Err(e),
            }
        }

        fn set_boot_order(&self, ids: &[String]) -> Result<()> {
            let bytes = encode_boot_order_bytes(ids)?;
            set_uefi_var("BootOrder", &bytes, EFI_ATTR_NV_BS_RT)
        }

        fn set_entry_active(&self, id: &str, active: bool) -> Result<()> {
            let var_name = format_boot_var_name(id)?;
            let (raw, attrs) = get_uefi_var(&var_name)?
                .ok_or_else(|| OsBootError::EntryNotFound(id.to_string()))?;
            let updated = set_load_option_active(&raw, active)?;
            set_uefi_var(&var_name, &updated, attrs)
        }

        fn delete_entry(&self, id: &str, force: bool) -> Result<()> {
            let norm = validate_boot_id(id)?;
            let state = self.read_state()?;
            if !force && state.boot_current.as_deref() == Some(norm.as_str()) {
                return Err(OsBootError::CannotDeleteCurrent(norm));
            }
            let var_name = format!("Boot{norm}");
            set_uefi_var(&var_name, &[], EFI_ATTR_NV_BS_RT)?;
            let new_order: Vec<String> = state.boot_order.into_iter().filter(|x| x != &norm).collect();
            self.set_boot_order(&new_order)?;
            if state.boot_next.as_deref() == Some(norm.as_str()) {
                let _ = self.clear_boot_next();
            }
            Ok(())
        }

        fn set_timeout(&self, seconds: u16) -> Result<()> {
            set_uefi_var("Timeout", &seconds.to_le_bytes(), EFI_ATTR_NV_BS_RT)
        }

        fn reboot_now(&self) -> Result<()> {
            let out = Command::new("shutdown").args(["/r", "/t", "0"]).output()?;
            if out.status.success() {
                Ok(())
            } else {
                Err(OsBootError::CommandFailed {
                    cmd: "shutdown /r /t 0".to_string(),
                    message: String::from_utf8_lossy(&out.stderr).trim().to_string(),
                })
            }
        }

        fn reboot_to_firmware(&self) -> Result<()> {
            let out = Command::new("shutdown").args(["/r", "/fw", "/t", "0"]).output()?;
            if out.status.success() {
                Ok(())
            } else {
                Err(OsBootError::CommandFailed {
                    cmd: "shutdown /r /fw /t 0".to_string(),
                    message: String::from_utf8_lossy(&out.stderr).trim().to_string(),
                })
            }
        }

        fn restore_backup(&self, payload: &BackupPayload, dry_run: bool) -> Result<RestoreResult> {
            let current = self.read_state()?;
            let diff = diff_backup(&current, payload);
            let mut restored_ids = Vec::new();
            let mut skipped_ids: Vec<String> = diff.existing_entries.iter().map(|e| e.id.clone()).collect();
            let mut warnings = Vec::new();

            for entry in &diff.missing_entries {
                if let Some(b64) = entry.raw_load_option_b64.as_deref() {
                    let raw = BASE64.decode(b64).map_err(|e| {
                        OsBootError::ParseError(format!("Invalid base64 in backup for Boot{}: {e}", entry.id))
                    })?;
                    if !dry_run {
                        set_uefi_var(&format!("Boot{}", entry.id), &raw, EFI_ATTR_NV_BS_RT)?;
                    }
                    restored_ids.push(entry.id.clone());
                } else {
                    skipped_ids.push(entry.id.clone());
                    warnings.push(format!(
                        "Skipped Boot{} ({}) — backup lacks raw_load_option_b64",
                        entry.id, entry.label
                    ));
                }
            }

            if diff.order_changed && !dry_run {
                self.set_boot_order(&payload.boot_order)?;
            }

            Ok(RestoreResult {
                dry_run,
                restored_ids,
                skipped_ids,
                order_updated: diff.order_changed,
                warnings,
            })
        }

        fn diagnose(&self) -> Result<DiagnosticReport> {
            let state = self.read_state()?;
            let grub = self.get_grub_status()?;
            let rtc = self.get_rtc_status()?;
            let fast_startup = self.get_fast_startup_status()?;
            let privilege = self.get_privilege_status()?;
            let mut issues = Vec::new();

            if fast_startup.enabled == Some(true) {
                issues.push(
                    "Windows Fast Startup is enabled; shared NTFS partitions may mount read-only in Ubuntu."
                        .to_string(),
                );
            }
            if rtc.mode != RtcMode::Utc {
                issues.push(
                    "Windows RealTimeIsUniversal is not set to UTC (1); dual-boot clocks may drift by timezone offset."
                        .to_string(),
                );
            }

            Ok(DiagnosticReport {
                healthy_count: state.entries.len(),
                orphaned_count: 0,
                missing_efi_count: 0,
                state,
                issues,
                grub,
                rtc,
                fast_startup,
                privilege,
            })
        }

        fn get_grub_status(&self) -> Result<GrubStatus> {
            Ok(GrubStatus {
                available: false,
                mode: GrubMode::NotApplicable,
                timeout_style: None,
                timeout: None,
                disable_os_prober: None,
                detail: "GRUB settings are managed from Ubuntu.".to_string(),
            })
        }

        fn set_grub_mode(&self, _pure_single_os: bool) -> Result<GrubStatus> {
            Err(OsBootError::Unsupported(
                "GRUB configuration can only be modified from Ubuntu".to_string(),
            ))
        }

        fn get_rtc_status(&self) -> Result<RtcStatus> {
            let val = read_reg_dword(
                "SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation",
                "RealTimeIsUniversal",
            );
            let mode = match val {
                Some(1) => RtcMode::Utc,
                _ => RtcMode::LocalTime,
            };
            Ok(RtcStatus {
                supported: true,
                mode,
                detail: match mode {
                    RtcMode::Utc => "RealTimeIsUniversal=1 (UTC hardware clock, matches Linux)".to_string(),
                    RtcMode::LocalTime => "Windows uses LocalTime RTC (RealTimeIsUniversal unset/0)".to_string(),
                    RtcMode::Unknown => "Unknown RTC state".to_string(),
                },
            })
        }

        fn set_rtc_mode(&self, mode: RtcMode) -> Result<RtcStatus> {
            let dword = match mode {
                RtcMode::Utc => 1u32,
                RtcMode::LocalTime => 0u32,
                RtcMode::Unknown => {
                    return Err(OsBootError::ParseError("Invalid RTC mode".to_string()))
                }
            };
            write_reg_dword(
                "SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation",
                "RealTimeIsUniversal",
                dword,
            )?;
            self.get_rtc_status()
        }

        fn get_fast_startup_status(&self) -> Result<FastStartupStatus> {
            let val = read_reg_dword(
                "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power",
                "HiberbootEnabled",
            );
            let enabled = val.map(|v| v != 0);
            Ok(FastStartupStatus {
                supported: true,
                enabled,
                detail: match enabled {
                    Some(true) => "Fast Startup (HiberbootEnabled=1) is ON — recommended OFF for dual-boot NTFS safety".to_string(),
                    Some(false) => "Fast Startup (HiberbootEnabled=0) is OFF (safe for dual-boot)".to_string(),
                    None => "HiberbootEnabled registry key not set".to_string(),
                },
            })
        }

        fn set_fast_startup(&self, enabled: bool) -> Result<FastStartupStatus> {
            write_reg_dword(
                "SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Power",
                "HiberbootEnabled",
                if enabled { 1 } else { 0 },
            )?;
            self.get_fast_startup_status()
        }

        fn get_privilege_status(&self) -> Result<PrivilegeStatus> {
            let elevated = enable_system_environment_privilege().is_ok();
            Ok(PrivilegeStatus {
                host_os: "windows".to_string(),
                is_elevated: elevated,
                passwordless_configured: elevated,
                current_user: std::env::var("USERNAME").ok(),
                detail: if elevated {
                    "Administrator / SeSystemEnvironmentPrivilege active".to_string()
                } else {
                    "Not elevated; run as Administrator or register elevated scheduled task".to_string()
                },
                setup_hint: if elevated {
                    None
                } else {
                    Some("Run scripts/windows/register-elevated-task.ps1 as Administrator for UAC-free startup".to_string())
                },
            })
        }
    }
}

#[cfg(not(target_os = "windows"))]
impl BootBackend for WindowsBackend {
    fn backend_name(&self) -> &'static str {
        "windows-uefi"
    }
    fn read_state(&self) -> Result<BootState> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn set_boot_next(&self, _id: &str) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn clear_boot_next(&self) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn set_boot_order(&self, _ids: &[String]) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn set_entry_active(&self, _id: &str, _active: bool) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn delete_entry(&self, _id: &str, _force: bool) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn set_timeout(&self, _seconds: u16) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn reboot_now(&self) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn reboot_to_firmware(&self) -> Result<()> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn restore_backup(&self, _payload: &BackupPayload, _dry_run: bool) -> Result<RestoreResult> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn diagnose(&self) -> Result<DiagnosticReport> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn get_grub_status(&self) -> Result<GrubStatus> {
        Ok(GrubStatus {
            available: false,
            mode: GrubMode::NotApplicable,
            timeout_style: None,
            timeout: None,
            disable_os_prober: None,
            detail: "Not on Linux".to_string(),
        })
    }
    fn set_grub_mode(&self, _pure_single_os: bool) -> Result<GrubStatus> {
        Err(OsBootError::Unsupported("GRUB backend requires Linux".to_string()))
    }
    fn get_rtc_status(&self) -> Result<RtcStatus> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn set_rtc_mode(&self, _mode: RtcMode) -> Result<RtcStatus> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn get_fast_startup_status(&self) -> Result<FastStartupStatus> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn set_fast_startup(&self, _enabled: bool) -> Result<FastStartupStatus> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
    fn get_privilege_status(&self) -> Result<PrivilegeStatus> {
        Err(OsBootError::Unsupported("Windows UEFI backend requires Windows".to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_and_decodes_boot_order_bytes() {
        let ids = vec!["0000".to_string(), "0003".to_string(), "000A".to_string()];
        let bytes = encode_boot_order_bytes(&ids).unwrap();
        assert_eq!(bytes, vec![0x00, 0x00, 0x03, 0x00, 0x0A, 0x00]);
        let decoded = parse_boot_order_bytes(&bytes).unwrap();
        assert_eq!(decoded, ids);
    }

    #[test]
    fn parses_reg_dword_little_endian() {
        assert_eq!(parse_reg_dword(&[1, 0, 0, 0]), Some(1));
        assert_eq!(parse_reg_dword(&[0, 0, 0, 0]), Some(0));
        assert_eq!(parse_reg_dword(&[1, 0]), None);
    }
}
