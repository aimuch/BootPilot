use crate::backup::{diff_backup, validate_boot_id};
use crate::efi_binary::strip_efivarfs_header;
use crate::model::{
    BackupPayload, BootEntry, BootState, DiagnosticReport, FastStartupStatus, GrubMode, GrubStatus,
    HealthStatus, OsBootError, OsKind, PrivilegeStatus, RestoreResult, Result, RtcMode, RtcStatus,
};
use crate::parse::efibootmgr::parse_efibootmgr_v;
use crate::parse::grub::{apply_grub_mode, parse_grub_config};
use crate::BootBackend;
use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const EFI_GLOBAL_GUID: &str = "8be4df61-93ca-11d2-aa0d-00e098032b8c";
const EFIVARS_DIR: &str = "/sys/firmware/efi/efivars";

/// Validate a Linux username for sudoers generation.
pub fn validate_username(user: &str) -> Result<&str> {
    let u = user.trim();
    if u.is_empty()
        || !u
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(OsBootError::ParseError(format!(
            "Invalid username '{user}' for sudoers generation"
        )));
    }
    Ok(u)
}

/// Generate a minimal `/etc/sudoers.d/bootpilot` rule without plaintext passwords.
pub fn generate_sudoers(user: &str) -> Result<String> {
    let user = validate_username(user)?;
    Ok(format!(
        "# BootPilot minimal passwordless UEFI & dual-boot helper rules\n\
         {user} ALL=(root) NOPASSWD: /usr/bin/efibootmgr, /usr/sbin/efibootmgr, /usr/bin/systemctl reboot, /usr/bin/systemctl reboot --firmware-setup, /usr/bin/timedatectl set-local-rtc 0, /usr/bin/timedatectl set-local-rtc 1, /usr/sbin/update-grub\n"
    ))
}

/// Result of inspecting an EFI binary inside a mounted ESP directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EspBinaryLookup {
    Found(PathBuf),
    NotFound,
    PermissionDenied,
}

/// Inspect an EFI binary path like `\EFI\MICROSOFT\BOOT\BOOTMGFW.EFI` inside an ESP mountpoint,
/// distinguishing missing files from restricted mount permissions (e.g. Ubuntu 24.04 `/boot/efi` with `umask=0077`).
pub fn inspect_esp_binary_case_insensitive(mount_root: &Path, efi_path: &str) -> EspBinaryLookup {
    let trimmed = efi_path.trim().trim_start_matches(['\\', '/']);
    if trimmed.is_empty() {
        return EspBinaryLookup::NotFound;
    }
    let mut cur = mount_root.to_path_buf();
    for seg in trimmed.split(['\\', '/']).filter(|s| !s.is_empty()) {
        let entries = match fs::read_dir(&cur) {
            Ok(rd) => rd,
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                return EspBinaryLookup::PermissionDenied;
            }
            Err(_) => return EspBinaryLookup::NotFound,
        };
        let mut matched = None;
        for entry in entries.flatten() {
            if let Some(name) = entry.file_name().to_str() {
                if name.eq_ignore_ascii_case(seg) {
                    matched = Some(entry.path());
                    break;
                }
            }
        }
        match matched {
            Some(next) => cur = next,
            None => return EspBinaryLookup::NotFound,
        }
    }
    match fs::metadata(&cur) {
        Ok(meta) if meta.is_file() => EspBinaryLookup::Found(cur),
        Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
            EspBinaryLookup::PermissionDenied
        }
        _ => EspBinaryLookup::NotFound,
    }
}

/// Resolve an EFI binary path like `\EFI\MICROSOFT\BOOT\BOOTMGFW.EFI` inside an ESP mountpoint,
/// using case-insensitive segment matching (since FAT32 is case-insensitive).
pub fn find_esp_binary_case_insensitive(mount_root: &Path, efi_path: &str) -> Option<PathBuf> {
    match inspect_esp_binary_case_insensitive(mount_root, efi_path) {
        EspBinaryLookup::Found(path) => Some(path),
        _ => None,
    }
}

/// Parse `lsblk -no PKNAME,PARTN <dev>` or `lsblk -J` style output to find parent disk and partition number.
pub fn parse_lsblk_pkname_partn(output: &str) -> Option<(String, u32)> {
    let line = output.lines().find(|l| !l.trim().is_empty())?;
    let mut parts = line.split_whitespace();
    let pkname = parts.next()?.trim();
    let partn = parts.next()?.trim().parse::<u32>().ok()?;
    if pkname.is_empty() {
        return None;
    }
    let disk = if pkname.starts_with("/dev/") {
        pkname.to_string()
    } else {
        format!("/dev/{pkname}")
    };
    Some((disk, partn))
}

pub struct LinuxBackend;

impl LinuxBackend {
    pub fn new() -> Self {
        Self
    }

    fn is_root() -> bool {
        Command::new("id")
            .arg("-u")
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .map(|s| s.trim() == "0")
            .unwrap_or(false)
    }

    fn has_graphical_session() -> bool {
        std::env::var_os("DISPLAY").is_some() || std::env::var_os("WAYLAND_DISPLAY").is_some()
    }

    fn can_sudo_nopasswd(&self) -> bool {
        Command::new("sudo")
            .args(["-n", "/usr/bin/efibootmgr"])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
            || Command::new("sudo")
                .args(["-n", "true"])
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false)
    }

    fn run_privileged(&self, prog: &str, args: &[&str]) -> Result<String> {
        let output = if Self::is_root() {
            Command::new(prog).args(args).output()?
        } else {
            let sudo_attempt = Command::new("sudo")
                .env("LC_ALL", "C")
                .arg("-n")
                .arg(prog)
                .args(args)
                .output()?;
            if sudo_attempt.status.success() {
                sudo_attempt
            } else {
                let stderr = String::from_utf8_lossy(&sudo_attempt.stderr);
                let needs_pw = stderr.contains("password is required")
                    || stderr.contains("a password is required")
                    || stderr.contains("需要密码");
                if needs_pw && Self::has_graphical_session() && which_exists("pkexec") {
                    let pk = Command::new("pkexec").arg(prog).args(args).output()?;
                    if pk.status.code() == Some(126) {
                        return Err(OsBootError::ElevationRequired(
                            "Authentication cancelled by user.".to_string(),
                        ));
                    }
                    pk
                } else if needs_pw {
                    return Err(OsBootError::ElevationRequired(
                        "Root permission required. Run `sudo bootpilot install-sudoers --apply` once to allow passwordless switching."
                            .to_string(),
                    ));
                } else {
                    sudo_attempt
                }
            }
        };

        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).to_string())
        } else {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let out = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let msg = if err.is_empty() { out } else { err };
            Err(OsBootError::CommandFailed {
                cmd: format!("{} {}", prog, args.join(" ")),
                message: msg,
            })
        }
    }

    fn read_os_indications_supported() -> bool {
        let prefix = format!("OsIndicationsSupported-{EFI_GLOBAL_GUID}");
        let path = Path::new(EFIVARS_DIR).join(prefix);
        if let Ok(bytes) = fs::read(path) {
            if bytes.len() >= 12 {
                // 4 bytes efivarfs attrs + 8 bytes uint64 bitmask; bit 0 = EFI_OS_INDICATIONS_BOOT_TO_FW_UI
                return (bytes[4] & 0x01) != 0;
            }
        }
        false
    }

    fn read_raw_load_option_b64(id: &str) -> Option<String> {
        let path = Path::new(EFIVARS_DIR).join(format!("Boot{id}-{EFI_GLOBAL_GUID}"));
        let bytes = fs::read(path).ok()?;
        let payload = strip_efivarfs_header(&bytes).ok()?;
        Some(BASE64.encode(payload))
    }

    fn read_mounted_vfat_parts() -> HashMap<String, PathBuf> {
        let mut map = HashMap::new();
        // Inspect /proc/mounts and match against /dev/disk/by-partuuid/*
        let Ok(mounts) = fs::read_to_string("/proc/mounts") else {
            return map;
        };
        let mut dev_to_mount: HashMap<PathBuf, PathBuf> = HashMap::new();
        for line in mounts.lines() {
            let mut cols = line.split_whitespace();
            let (Some(dev), Some(mnt)) = (cols.next(), cols.next()) else {
                continue;
            };
            if dev.starts_with("/dev/") {
                if let Ok(canon) = fs::canonicalize(dev) {
                    dev_to_mount.insert(canon, PathBuf::from(mnt));
                }
            }
        }

        if let Ok(entries) = fs::read_dir("/dev/disk/by-partuuid") {
            for ent in entries.flatten() {
                if let Some(uuid) = ent.file_name().to_str() {
                    if let Ok(canon) = fs::canonicalize(ent.path()) {
                        if let Some(mnt) = dev_to_mount.get(&canon) {
                            map.insert(uuid.to_ascii_lowercase(), mnt.clone());
                        }
                    }
                }
            }
        }
        map
    }

    fn verify_entry_health(entry: &mut BootEntry, mounted_esps: &HashMap<String, PathBuf>) {
        if matches!(
            entry.os_kind,
            OsKind::Optical | OsKind::Usb | OsKind::Network | OsKind::FirmwareUtility
        ) {
            entry.health = HealthStatus::HardwareDevice;
            return;
        }

        let Some(partuuid) = entry.partition_uuid.as_deref() else {
            entry.health = HealthStatus::Unverified;
            return;
        };

        let by_partuuid = Path::new("/dev/disk/by-partuuid").join(partuuid);
        if !by_partuuid.exists() {
            entry.health = HealthStatus::OrphanedPartition;
            entry.health_detail = Some(format!("Partition PARTUUID {partuuid} not present on any disk"));
            return;
        }

        if let Some(mnt) = mounted_esps.get(&partuuid.to_ascii_lowercase()) {
            if let Some(efi_path) = entry.efi_path.as_deref() {
                match inspect_esp_binary_case_insensitive(mnt, efi_path) {
                    EspBinaryLookup::Found(found) => {
                        entry.health = HealthStatus::Healthy;
                        entry.health_detail = Some(format!("Verified at {}", found.display()));
                    }
                    EspBinaryLookup::PermissionDenied => {
                        // Ubuntu 24.04 mounts /boot/efi with umask=0077 (root-only 0700).
                        // Partition exists and is actively mounted; do not falsely flag as missing EFI.
                        entry.health = HealthStatus::Healthy;
                        entry.health_detail = Some(format!(
                            "Mounted ESP at {} (root-only 0700 permissions; binary inspection skipped without root)",
                            mnt.display()
                        ));
                    }
                    EspBinaryLookup::NotFound => {
                        entry.health = HealthStatus::MissingEfiFile;
                        entry.health_detail = Some(format!(
                            "Partition mounted at {} but EFI binary {} not found",
                            mnt.display(),
                            efi_path
                        ));
                    }
                }
            } else {
                entry.health = HealthStatus::Healthy;
                entry.health_detail = Some(format!("Partition present and mounted at {}", mnt.display()));
            }
        } else {
            // Partition exists on disk (e.g. Windows ESP on nvme1n1p1 when not mounted in Ubuntu)
            entry.health = HealthStatus::Healthy;
            entry.health_detail = Some(format!(
                "GPT partition {partuuid} present (unmounted ESP; binary uninspected without mount)"
            ));
        }
    }

    fn resolve_efibootmgr_bin() -> &'static str {
        if Path::new("/usr/bin/efibootmgr").exists() {
            "/usr/bin/efibootmgr"
        } else if Path::new("/usr/sbin/efibootmgr").exists() {
            "/usr/sbin/efibootmgr"
        } else {
            "efibootmgr"
        }
    }
}

fn which_exists(bin: &str) -> bool {
    Command::new("which")
        .arg(bin)
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

impl Default for LinuxBackend {
    fn default() -> Self {
        Self::new()
    }
}

impl BootBackend for LinuxBackend {
    fn backend_name(&self) -> &'static str {
        "linux-uefi"
    }

    fn read_state(&self) -> Result<BootState> {
        let bin = Self::resolve_efibootmgr_bin();
        let out = Command::new(bin).arg("-v").output().map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                OsBootError::Unsupported(
                    "efibootmgr not found; install it with `sudo apt install efibootmgr`."
                        .to_string(),
                )
            } else {
                OsBootError::Io(e)
            }
        })?;
        if !out.status.success() {
            return Err(OsBootError::CommandFailed {
                cmd: format!("{bin} -v"),
                message: String::from_utf8_lossy(&out.stderr).trim().to_string(),
            });
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let mut parsed = parse_efibootmgr_v(&stdout)?;
        let mounted_esps = Self::read_mounted_vfat_parts();

        for entry in &mut parsed.entries {
            entry.raw_load_option_b64 = Self::read_raw_load_option_b64(&entry.id);
            Self::verify_entry_health(entry, &mounted_esps);
        }

        Ok(BootState {
            backend_name: self.backend_name().to_string(),
            host_os: "linux".to_string(),
            is_mock: false,
            boot_current: parsed.boot_current,
            boot_next: parsed.boot_next,
            boot_order: parsed.boot_order,
            timeout_seconds: parsed.timeout_seconds,
            firmware_reboot_supported: Self::read_os_indications_supported(),
            entries: parsed.entries,
        })
    }

    fn set_boot_next(&self, id: &str) -> Result<()> {
        let norm = validate_boot_id(id)?;
        let state = self.read_state()?;
        if state.find_entry(&norm).is_none() {
            return Err(OsBootError::EntryNotFound(norm));
        }
        let bin = Self::resolve_efibootmgr_bin();
        self.run_privileged(bin, &["-n", &norm])?;
        Ok(())
    }

    fn clear_boot_next(&self) -> Result<()> {
        let bin = Self::resolve_efibootmgr_bin();
        self.run_privileged(bin, &["-N"])?;
        Ok(())
    }

    fn set_boot_order(&self, ids: &[String]) -> Result<()> {
        let mut norm_ids = Vec::with_capacity(ids.len());
        for raw in ids {
            let norm = validate_boot_id(raw)?;
            if !norm_ids.contains(&norm) {
                norm_ids.push(norm);
            }
        }
        if norm_ids.is_empty() {
            return Err(OsBootError::ParseError("BootOrder cannot be empty".to_string()));
        }
        let joined = norm_ids.join(",");
        let bin = Self::resolve_efibootmgr_bin();
        self.run_privileged(bin, &["-o", &joined])?;
        Ok(())
    }

    fn set_entry_active(&self, id: &str, active: bool) -> Result<()> {
        let norm = validate_boot_id(id)?;
        let flag = if active { "-a" } else { "-A" };
        let bin = Self::resolve_efibootmgr_bin();
        self.run_privileged(bin, &["-b", &norm, flag])?;
        Ok(())
    }

    fn delete_entry(&self, id: &str, force: bool) -> Result<()> {
        let norm = validate_boot_id(id)?;
        let state = self.read_state()?;
        if !force && state.boot_current.as_deref() == Some(norm.as_str()) {
            return Err(OsBootError::CannotDeleteCurrent(norm));
        }
        let bin = Self::resolve_efibootmgr_bin();
        self.run_privileged(bin, &["-b", &norm, "-B"])?;
        Ok(())
    }

    fn set_timeout(&self, seconds: u16) -> Result<()> {
        let secs = seconds.to_string();
        let bin = Self::resolve_efibootmgr_bin();
        self.run_privileged(bin, &["-t", &secs])?;
        Ok(())
    }

    fn reboot_now(&self) -> Result<()> {
        self.run_privileged("/usr/bin/systemctl", &["reboot"])?;
        Ok(())
    }

    fn reboot_to_firmware(&self) -> Result<()> {
        self.run_privileged("/usr/bin/systemctl", &["reboot", "--firmware-setup"])?;
        Ok(())
    }

    fn restore_backup(&self, payload: &BackupPayload, dry_run: bool) -> Result<RestoreResult> {
        let current = self.read_state()?;
        let diff = diff_backup(&current, payload);
        let mut restored_ids = Vec::new();
        let mut skipped_ids: Vec<String> = diff.existing_entries.iter().map(|e| e.id.clone()).collect();
        let mut warnings = Vec::new();
        let bin = Self::resolve_efibootmgr_bin();

        for entry in &diff.missing_entries {
            let (Some(partuuid), Some(efi_path)) = (entry.partition_uuid.as_deref(), entry.efi_path.as_deref()) else {
                skipped_ids.push(entry.id.clone());
                warnings.push(format!(
                    "Skipped Boot{} ({}) — no GPT partition UUID / EFI path",
                    entry.id, entry.label
                ));
                continue;
            };

            let by_part = Path::new("/dev/disk/by-partuuid").join(partuuid);
            if !by_part.exists() {
                skipped_ids.push(entry.id.clone());
                warnings.push(format!(
                    "Skipped Boot{} ({}) — partition {partuuid} not attached",
                    entry.id, entry.label
                ));
                continue;
            }

            let lsblk_out = Command::new("lsblk")
                .args(["-no", "PKNAME,PARTN"])
                .arg(&by_part)
                .output()?;
            let lsblk_str = String::from_utf8_lossy(&lsblk_out.stdout);
            let Some((disk, partn)) = parse_lsblk_pkname_partn(&lsblk_str) else {
                skipped_ids.push(entry.id.clone());
                warnings.push(format!(
                    "Skipped Boot{} ({}) — failed to resolve disk/partition from lsblk",
                    entry.id, entry.label
                ));
                continue;
            };

            let partn_str = partn.to_string();
            if dry_run {
                restored_ids.push(entry.id.clone());
            } else {
                self.run_privileged(
                    bin,
                    &[
                        "-c",
                        "-d",
                        &disk,
                        "-p",
                        &partn_str,
                        "-L",
                        &entry.label,
                        "-l",
                        efi_path,
                    ],
                )?;
                restored_ids.push(entry.id.clone());
            }
        }

        let mut order_updated = false;
        if diff.order_changed && !dry_run {
            let refreshed = self.read_state()?;
            let mut desired = Vec::new();
            for b_id in &payload.boot_order {
                if let Some(orig) = payload.entries.iter().find(|e| &e.id == b_id) {
                    if let Some(matched) = refreshed.entries.iter().find(|cur| {
                        cur.id == orig.id
                            || (cur.partition_uuid == orig.partition_uuid
                                && cur.efi_path == orig.efi_path
                                && cur.label == orig.label)
                    }) {
                        if !desired.contains(&matched.id) {
                            desired.push(matched.id.clone());
                        }
                    }
                }
            }
            if !desired.is_empty() {
                self.set_boot_order(&desired)?;
                order_updated = true;
            }
        } else if diff.order_changed && dry_run {
            order_updated = true;
        }

        Ok(RestoreResult {
            dry_run,
            restored_ids,
            skipped_ids,
            order_updated,
            warnings,
        })
    }

    fn diagnose(&self) -> Result<DiagnosticReport> {
        let state = self.read_state()?;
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
                        "Boot{} ({}): {}",
                        entry.id,
                        entry.label,
                        entry.health_detail.as_deref().unwrap_or("missing partition")
                    ));
                }
                HealthStatus::MissingEfiFile => {
                    missing_efi_count += 1;
                    issues.push(format!(
                        "Boot{} ({}): {}",
                        entry.id,
                        entry.label,
                        entry.health_detail.as_deref().unwrap_or("missing EFI binary")
                    ));
                }
                HealthStatus::Unverified | HealthStatus::HardwareDevice => {}
            }
        }

        let grub = self.get_grub_status()?;
        if grub.available && grub.mode != GrubMode::PureSingleOs {
            issues.push(
                "GRUB is not in Pure Single-OS mode (disable os-prober so Ubuntu boots independently in 0s)".to_string(),
            );
        }

        let rtc = self.get_rtc_status()?;
        let fast_startup = self.get_fast_startup_status()?;
        let privilege = self.get_privilege_status()?;

        Ok(DiagnosticReport {
            state,
            healthy_count,
            orphaned_count,
            missing_efi_count,
            issues,
            grub,
            rtc,
            fast_startup,
            privilege,
        })
    }

    fn get_grub_status(&self) -> Result<GrubStatus> {
        let path = Path::new("/etc/default/grub");
        if !path.exists() {
            return Ok(GrubStatus {
                available: false,
                mode: GrubMode::NotApplicable,
                timeout_style: None,
                timeout: None,
                disable_os_prober: None,
                detail: "/etc/default/grub not found".to_string(),
            });
        }
        let content = fs::read_to_string(path)?;
        Ok(parse_grub_config(&content))
    }

    fn set_grub_mode(&self, pure_single_os: bool) -> Result<GrubStatus> {
        let path = Path::new("/etc/default/grub");
        if !path.exists() {
            return Err(OsBootError::Unsupported(
                "/etc/default/grub does not exist on this system".to_string(),
            ));
        }
        let content = fs::read_to_string(path)?;
        let updated = apply_grub_mode(&content, pure_single_os);

        let tmp_path = std::env::temp_dir().join(format!("bootpilot-grub-{}", std::process::id()));
        fs::write(&tmp_path, &updated)?;

        // Backup existing /etc/default/grub and install new config atomically as root
        self.run_privileged(
            "/bin/cp",
            &["-p", "/etc/default/grub", "/etc/default/grub.bootpilot.bak"],
        )?;
        let tmp_str = tmp_path.to_string_lossy().to_string();
        let copy_res = self.run_privileged("/usr/bin/install", &["-m", "0644", &tmp_str, "/etc/default/grub"]);
        let _ = fs::remove_file(&tmp_path);
        copy_res?;

        self.run_privileged("/usr/sbin/update-grub", &[])?;
        self.get_grub_status()
    }

    fn get_rtc_status(&self) -> Result<RtcStatus> {
        let out = Command::new("timedatectl")
            .args(["show", "-p", "LocalRTC", "--value"])
            .output()?;
        if !out.status.success() {
            return Ok(RtcStatus {
                supported: false,
                mode: RtcMode::Unknown,
                detail: "timedatectl unavailable".to_string(),
            });
        }
        let val = String::from_utf8_lossy(&out.stdout).trim().to_string();
        let mode = match val.as_str() {
            "no" | "false" | "0" => RtcMode::Utc,
            "yes" | "true" | "1" => RtcMode::LocalTime,
            _ => RtcMode::Unknown,
        };
        Ok(RtcStatus {
            supported: true,
            mode,
            detail: match mode {
                RtcMode::Utc => "Linux hardware clock uses UTC (recommended with Windows RealTimeIsUniversal=1)".to_string(),
                RtcMode::LocalTime => "Linux hardware clock uses LocalTime (matches default Windows RTC)".to_string(),
                RtcMode::Unknown => format!("Unexpected timedatectl LocalRTC value: {val}"),
            },
        })
    }

    fn set_rtc_mode(&self, mode: RtcMode) -> Result<RtcStatus> {
        let arg = match mode {
            RtcMode::Utc => "0",
            RtcMode::LocalTime => "1",
            RtcMode::Unknown => {
                return Err(OsBootError::ParseError(
                    "Cannot set RTC mode to Unknown".to_string(),
                ))
            }
        };
        self.run_privileged("/usr/bin/timedatectl", &["set-local-rtc", arg])?;
        self.get_rtc_status()
    }

    fn get_fast_startup_status(&self) -> Result<FastStartupStatus> {
        Ok(FastStartupStatus {
            supported: false,
            enabled: None,
            detail: "Fast Startup is a Windows-only registry setting; inspect/disable it inside Windows.".to_string(),
        })
    }

    fn set_fast_startup(&self, _enabled: bool) -> Result<FastStartupStatus> {
        Err(OsBootError::Unsupported(
            "Fast Startup can only be modified when booted in Windows".to_string(),
        ))
    }

    fn get_privilege_status(&self) -> Result<PrivilegeStatus> {
        let is_elevated = Self::is_root();
        let passwordless = is_elevated || self.can_sudo_nopasswd();
        let user = std::env::var("USER").ok();
        let rule_preview = user
            .as_deref()
            .and_then(|u| generate_sudoers(u).ok())
            .unwrap_or_default();

        Ok(PrivilegeStatus {
            host_os: "linux".to_string(),
            is_elevated,
            passwordless_configured: passwordless,
            current_user: user,
            detail: if is_elevated {
                "Running as root".to_string()
            } else if passwordless {
                "Passwordless sudo configured for BootPilot commands".to_string()
            } else {
                "Standard user; writes will prompt via pkexec or require sudoers rule".to_string()
            },
            setup_hint: if passwordless {
                None
            } else {
                Some(format!(
                    "Run `sudo bootpilot install-sudoers --apply` or install /etc/sudoers.d/bootpilot:\n{rule_preview}"
                ))
            },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_minimal_sudoers_rule() {
        let rule = generate_sudoers("andy").unwrap();
        assert!(rule.contains("andy ALL=(root) NOPASSWD:"));
        assert!(rule.contains("/usr/bin/efibootmgr"));
        assert!(rule.contains("/usr/bin/systemctl reboot --firmware-setup"));
        assert!(validate_username("andy;rm -rf /").is_err());
    }

    #[test]
    fn parses_lsblk_pkname_and_partn() {
        assert_eq!(
            parse_lsblk_pkname_partn("nvme1n1 1\n"),
            Some(("/dev/nvme1n1".to_string(), 1))
        );
        assert_eq!(parse_lsblk_pkname_partn(""), None);
    }

    #[test]
    fn finds_efi_binary_case_insensitively() {
        let tmp = std::env::temp_dir().join(format!("bootpilot-esp-test-{}", std::process::id()));
        let dir = tmp.join("EFI").join("Microsoft").join("Boot");
        fs::create_dir_all(&dir).unwrap();
        let bin = dir.join("bootmgfw.efi");
        fs::write(&bin, b"MZ").unwrap();

        let found = find_esp_binary_case_insensitive(&tmp, "\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI");
        assert_eq!(found, Some(bin));
        assert_eq!(
            inspect_esp_binary_case_insensitive(&tmp, "\\EFI\\MISSING\\NONE.EFI"),
            EspBinaryLookup::NotFound
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[cfg(unix)]
    #[test]
    fn distinguishes_restricted_esp_permissions_from_missing_efi() {
        use std::os::unix::fs::PermissionsExt;

        if LinuxBackend::is_root() {
            return;
        }
        let tmp = std::env::temp_dir().join(format!("bootpilot-esp-perm-{}", std::process::id()));
        let dir = tmp.join("EFI").join("ubuntu");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("shimx64.efi"), b"MZ").unwrap();
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o000)).unwrap();

        let lookup = inspect_esp_binary_case_insensitive(&tmp, "\\EFI\\UBUNTU\\SHIMX64.EFI");
        fs::set_permissions(&tmp, fs::Permissions::from_mode(0o755)).unwrap();
        let _ = fs::remove_dir_all(&tmp);

        assert_eq!(lookup, EspBinaryLookup::PermissionDenied);
    }
}
