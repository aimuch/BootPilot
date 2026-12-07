use bootpilot_core::backup::create_backup;
use bootpilot_core::BootBackend;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager, Wry};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub theme_mode: String,
    pub accent_color: String,
    pub language: String,
    pub launch_at_startup: bool,
    pub start_minimized: bool,
    pub close_to_tray: bool,
    pub confirm_before_reboot: bool,
    pub auto_check_updates: bool,
    pub update_channel: String,
    pub auto_backup_before_write: bool,
    pub backup_dir: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_mode: "dark".to_string(),
            accent_color: "sky".to_string(),
            language: "zh-CN".to_string(),
            launch_at_startup: false,
            start_minimized: false,
            close_to_tray: true,
            confirm_before_reboot: true,
            auto_check_updates: true,
            update_channel: "stable".to_string(),
            auto_backup_before_write: true,
            backup_dir: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AppInfo {
    pub version: String,
    pub os: String,
    pub arch: String,
    pub default_backup_dir: String,
    pub config_file_path: String,
    pub repo_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AutoBackupItem {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub modified_unix: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuickBackupResult {
    pub path: String,
    pub entries_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct CliStatus {
    pub in_path: bool,
    pub resolved_path: Option<String>,
    pub bundled_path: Option<String>,
    pub detail: String,
}

pub fn settings_file_path(app: &AppHandle<Wry>) -> PathBuf {
    let base = app
        .path()
        .app_config_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("bootpilot-config"));
    base.join("settings.json")
}

pub fn default_backup_dir(app: &AppHandle<Wry>) -> PathBuf {
    let base = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("bootpilot-data"));
    base.join("backups")
}

pub fn effective_backup_dir(app: &AppHandle<Wry>, settings: &AppSettings) -> PathBuf {
    if let Some(custom) = settings.backup_dir.as_deref() {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    default_backup_dir(app)
}

pub fn load_settings(app: &AppHandle<Wry>) -> AppSettings {
    let path = settings_file_path(app);
    let mut settings = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str::<AppSettings>(&s).ok())
        .unwrap_or_default();
    // Reflect actual OS autostart registration
    settings.launch_at_startup = query_autostart();
    settings
}

pub fn persist_settings(app: &AppHandle<Wry>, settings: &AppSettings) -> Result<(), String> {
    let path = settings_file_path(app);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

pub fn get_app_info(app: &AppHandle<Wry>) -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        default_backup_dir: default_backup_dir(app).to_string_lossy().to_string(),
        config_file_path: settings_file_path(app).to_string_lossy().to_string(),
        repo_url: "https://github.com/aimuch/BootPilot".to_string(),
    }
}

/// Automatically create a timestamped NVRAM snapshot before modifying BootOrder / deleting / restoring.
pub fn maybe_auto_backup(
    app: &AppHandle<Wry>,
    settings: &AppSettings,
    backend: &dyn BootBackend,
    reason: &str,
) {
    if !settings.auto_backup_before_write {
        return;
    }
    let Ok(state) = backend.read_state() else {
        return;
    };
    let dir = effective_backup_dir(app, settings);
    if fs::create_dir_all(&dir).is_err() {
        return;
    }
    let payload = create_backup(&state);
    let Ok(json) = serde_json::to_string_pretty(&payload) else {
        return;
    };
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let filename = format!("bootpilot-auto-{reason}-{stamp}.json");
    let _ = fs::write(dir.join(filename), json);
    prune_old_auto_backups(&dir, 20);
}

fn prune_old_auto_backups(dir: &Path, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut autos: Vec<(u64, PathBuf)> = entries
        .flatten()
        .filter_map(|ent| {
            let name = ent.file_name().to_string_lossy().to_string();
            if !name.starts_with("bootpilot-auto-") || !name.ends_with(".json") {
                return None;
            }
            let modified = ent
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            Some((modified, ent.path()))
        })
        .collect();
    if autos.len() <= keep {
        return;
    }
    autos.sort_by_key(|a| std::cmp::Reverse(a.0));
    for (_, path) in autos.into_iter().skip(keep) {
        let _ = fs::remove_file(path);
    }
}

pub fn run_quick_backup(
    app: &AppHandle<Wry>,
    settings: &AppSettings,
    backend: &dyn BootBackend,
) -> Result<QuickBackupResult, String> {
    let state = backend.read_state().map_err(|e| e.to_string())?;
    let payload = create_backup(&state);
    let dir = effective_backup_dir(app, settings);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let path = dir.join(format!("bootpilot-nvram-{stamp}.json"));
    let json = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())?;
    Ok(QuickBackupResult {
        path: path.to_string_lossy().to_string(),
        entries_count: payload.entries.len(),
    })
}

pub fn list_backups(app: &AppHandle<Wry>, settings: &AppSettings) -> Vec<AutoBackupItem> {
    let dir = effective_backup_dir(app, settings);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut items: Vec<AutoBackupItem> = entries
        .flatten()
        .filter_map(|ent| {
            let path = ent.path();
            if path.extension().and_then(|s| s.to_str()) != Some("json") {
                return None;
            }
            let meta = ent.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let modified_unix = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            Some(AutoBackupItem {
                name: ent.file_name().to_string_lossy().to_string(),
                path: path.to_string_lossy().to_string(),
                size_bytes: meta.len(),
                modified_unix,
            })
        })
        .collect();
    items.sort_by_key(|a| std::cmp::Reverse(a.modified_unix));
    items.truncate(30);
    items
}

pub fn open_path_in_file_manager(path: &Path) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb: Vec<u16> = std::ffi::OsStr::new("open")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let target: Vec<u16> = path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let ret = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (ret as isize) <= 32 {
            return Err(format!("Failed to open folder (code {})", ret as isize));
        }
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

pub fn open_external_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("Only https:// URLs are allowed".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb: Vec<u16> = std::ffi::OsStr::new("open")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let target: Vec<u16> = std::ffi::OsStr::new(trimmed)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let ret = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (ret as isize) <= 32 {
            return Err(format!("Failed to open URL (code {})", ret as isize));
        }
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(trimmed)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

// ============================================================
// Cross-platform Launch at Startup (Autostart)
// ============================================================

#[cfg(target_os = "linux")]
fn linux_autostart_desktop_path() -> Option<PathBuf> {
    if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
        if !xdg.trim().is_empty() {
            return Some(PathBuf::from(xdg).join("autostart").join("bootpilot.desktop"));
        }
    }
    std::env::var("HOME")
        .ok()
        .map(|h| PathBuf::from(h).join(".config/autostart/bootpilot.desktop"))
}

#[cfg(target_os = "macos")]
fn macos_launch_agent_path() -> Option<PathBuf> {
    std::env::var("HOME").ok().map(|h| {
        PathBuf::from(h).join("Library/LaunchAgents/dev.bootpilot.desktop.plist")
    })
}

pub fn query_autostart() -> bool {
    #[cfg(target_os = "linux")]
    {
        linux_autostart_desktop_path()
            .map(|p| p.exists())
            .unwrap_or(false)
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("schtasks")
            .args(["/Query", "/TN", "BootPilotElevatedTray"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
    }

    #[cfg(target_os = "macos")]
    {
        macos_launch_agent_path()
            .map(|p| p.exists())
            .unwrap_or(false)
    }
}

pub fn apply_autostart(enabled: bool, start_minimized: bool) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        let path = linux_autostart_desktop_path()
            .ok_or_else(|| "Unable to determine ~/.config/autostart directory".to_string())?;
        if !enabled {
            if path.exists() {
                fs::remove_file(&path).map_err(|e| e.to_string())?;
            }
            return Ok(());
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        // Prefer APPIMAGE path when running from an AppImage so autostart survives reboot
        let exe = std::env::var("APPIMAGE")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(PathBuf::from)
            .or_else(|| std::env::current_exe().ok())
            .ok_or_else(|| "Unable to locate BootPilot executable".to_string())?;
        let exe_escaped = exe.to_string_lossy().replace('"', "\\\"");
        let exec_line = if start_minimized {
            format!("\"{exe_escaped}\" --minimized")
        } else {
            format!("\"{exe_escaped}\"")
        };
        let desktop = format!(
            "[Desktop Entry]\n\
             Type=Application\n\
             Version=1.0\n\
             Name=BootPilot\n\
             Comment=UEFI NVRAM Dual-Boot Manager\n\
             Exec={exec_line}\n\
             Terminal=false\n\
             X-GNOME-Autostart-enabled=true\n"
        );
        fs::write(&path, desktop).map_err(|e| e.to_string())?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        if !enabled {
            let out = std::process::Command::new("schtasks")
                .args(["/Delete", "/TN", "BootPilotElevatedTray", "/F"])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .map_err(|e| e.to_string())?;
            if out.status.success() || !query_autostart() {
                return Ok(());
            }
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }

        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let tr = if start_minimized {
            format!("\"{}\" --minimized", exe.to_string_lossy())
        } else {
            format!("\"{}\"", exe.to_string_lossy())
        };
        let out = std::process::Command::new("schtasks")
            .args([
                "/Create",
                "/TN",
                "BootPilotElevatedTray",
                "/TR",
                &tr,
                "/SC",
                "ONLOGON",
                "/RL",
                "HIGHEST",
                "/F",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            Err(if stderr.is_empty() { stdout } else { stderr })
        }
    }

    #[cfg(target_os = "macos")]
    {
        let path = macos_launch_agent_path()
            .ok_or_else(|| "Unable to resolve ~/Library/LaunchAgents".to_string())?;
        if !enabled {
            if path.exists() {
                fs::remove_file(&path).map_err(|e| e.to_string())?;
            }
            return Ok(());
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let exe_str = exe.to_string_lossy();
        let min_arg = if start_minimized {
            "\n    <string>--minimized</string>"
        } else {
            ""
        };
        let plist = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
             <!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n\
             <plist version=\"1.0\">\n\
             <dict>\n\
               <key>Label</key>\n\
               <string>dev.bootpilot.desktop</string>\n\
               <key>ProgramArguments</key>\n\
               <array>\n\
                 <string>{exe_str}</string>{min_arg}\n\
               </array>\n\
               <key>RunAtLoad</key>\n\
               <true/>\n\
             </dict>\n\
             </plist>\n"
        );
        fs::write(&path, plist).map_err(|e| e.to_string())?;
        Ok(())
    }
}

// ============================================================
// CLI (`bootpilot`) Detection & PATH Installation
// ============================================================

fn cli_binary_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "bootpilot.exe"
    } else {
        "bootpilot"
    }
}

fn detect_bundled_cli() -> Option<PathBuf> {
    let bin_name = cli_binary_name();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join(bin_name);
            if sibling.is_file() {
                return Some(sibling);
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        if let Ok(appdir) = std::env::var("APPDIR") {
            let candidate = PathBuf::from(appdir).join("usr/bin").join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn find_cli_in_path() -> Option<PathBuf> {
    let bin_name = cli_binary_name();
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        if let Ok(out) = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                "[Environment]::GetEnvironmentVariable('Path', 'User')",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if out.status.success() {
                let raw = String::from_utf8_lossy(&out.stdout);
                for dir in raw.trim().split(';').filter(|s| !s.trim().is_empty()) {
                    let candidate = PathBuf::from(dir.trim()).join(bin_name);
                    if candidate.is_file() {
                        return Some(candidate);
                    }
                }
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        for fallback_dir in ["/usr/bin", "/usr/local/bin"] {
            let candidate = Path::new(fallback_dir).join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let candidate = PathBuf::from(home).join(".local/bin").join(bin_name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

pub fn get_cli_status() -> CliStatus {
    let resolved = find_cli_in_path();
    let bundled = detect_bundled_cli();
    let in_path = resolved.is_some();
    let detail = if let Some(ref p) = resolved {
        format!("Ready at {}", p.display())
    } else if let Some(ref b) = bundled {
        format!("Bundled at {} (not yet in PATH)", b.display())
    } else {
        "CLI binary not detected in PATH or app directory".to_string()
    };

    CliStatus {
        in_path,
        resolved_path: resolved.map(|p| p.to_string_lossy().to_string()),
        bundled_path: bundled.map(|p| p.to_string_lossy().to_string()),
        detail,
    }
}

pub fn install_cli_to_path() -> Result<CliStatus, String> {
    let bundled = detect_bundled_cli()
        .or_else(find_cli_in_path)
        .ok_or_else(|| {
            "Bundled `bootpilot` CLI executable was not found alongside BootPilot.".to_string()
        })?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let dir = bundled
            .parent()
            .ok_or_else(|| "Unable to determine CLI directory".to_string())?;
        let dir_str = dir.to_string_lossy().replace('\'', "''");
        let script = format!(
            "$dir = '{dir_str}'.TrimEnd('\\'); \
             $cur = [Environment]::GetEnvironmentVariable('Path', 'User'); \
             $parts = @(); \
             if ($cur) {{ $parts = $cur.Split(';') | Where-Object {{ $_ -and $_.Trim() -ne '' }} }}; \
             if (-not ($parts | Where-Object {{ $_.TrimEnd('\\') -ieq $dir }})) {{ \
               [Environment]::SetEnvironmentVariable('Path', (($parts + $dir) -join ';'), 'User') \
             }}"
        );
        let out = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &script,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "Failed to update Windows User PATH".to_string()
            } else {
                err
            });
        }
        Ok(get_cli_status())
    }

    #[cfg(not(target_os = "windows"))]
    {
        use std::os::unix::fs::PermissionsExt;
        let home = std::env::var("HOME")
            .map_err(|_| "Unable to determine HOME directory".to_string())?;
        let target_dir = PathBuf::from(home).join(".local/bin");
        fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
        let target_path = target_dir.join("bootpilot");
        if bundled != target_path {
            fs::copy(&bundled, &target_path).map_err(|e| e.to_string())?;
        }
        fs::set_permissions(&target_path, fs::Permissions::from_mode(0o755))
            .map_err(|e| e.to_string())?;
        Ok(get_cli_status())
    }
}
