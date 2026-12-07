mod settings;
mod tray;

use bootpilot_core::backup::{create_backup, diff_backup};
use bootpilot_core::platform::linux::generate_sudoers;
use bootpilot_core::{
    create_backend, BackupDiff, BackupPayload, BootBackend, BootState, DiagnosticReport,
    ErrorPayload, FastStartupStatus, GrubStatus, OsBootError, RestoreResult, RtcMode, RtcStatus,
};
use settings::{AppInfo, AppSettings, AutoBackupItem, CliStatus, QuickBackupResult};
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Manager, State, WindowEvent, Wry};

struct AppState {
    backend: Arc<dyn BootBackend>,
    settings: RwLock<AppSettings>,
}

fn map_core_err(err: OsBootError) -> ErrorPayload {
    err.to_payload()
}

fn map_plain_err(code: &str, err: impl std::fmt::Display) -> ErrorPayload {
    ErrorPayload {
        code: code.to_string(),
        message: err.to_string(),
        recoverable: matches!(code, "elevation_required" | "elevation_cancelled"),
        hint: None,
    }
}

fn snapshot_settings(state: &AppState) -> AppSettings {
    state
        .settings
        .read()
        .map(|g| g.clone())
        .unwrap_or_default()
}

#[tauri::command]
fn get_boot_state(state: State<AppState>) -> Result<BootState, ErrorPayload> {
    state.backend.read_state().map_err(map_core_err)
}

#[tauri::command]
fn diagnose(state: State<AppState>) -> Result<DiagnosticReport, ErrorPayload> {
    state.backend.diagnose().map_err(map_core_err)
}

#[tauri::command]
fn set_boot_next(
    app: AppHandle<Wry>,
    state: State<AppState>,
    id: String,
    reboot: bool,
) -> Result<BootState, ErrorPayload> {
    state.backend.set_boot_next(&id).map_err(map_core_err)?;
    if reboot {
        state.backend.reboot_now().map_err(map_core_err)?;
    }
    let updated = state.backend.read_state().map_err(map_core_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn clear_boot_next(
    app: AppHandle<Wry>,
    state: State<AppState>,
) -> Result<BootState, ErrorPayload> {
    state.backend.clear_boot_next().map_err(map_core_err)?;
    let updated = state.backend.read_state().map_err(map_core_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_boot_order(
    app: AppHandle<Wry>,
    state: State<AppState>,
    ids: Vec<String>,
) -> Result<BootState, ErrorPayload> {
    let cur_settings = snapshot_settings(&state);
    settings::maybe_auto_backup(&app, &cur_settings, state.backend.as_ref(), "order");
    state.backend.set_boot_order(&ids).map_err(map_core_err)?;
    let updated = state.backend.read_state().map_err(map_core_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_entry_active(
    app: AppHandle<Wry>,
    state: State<AppState>,
    id: String,
    active: bool,
) -> Result<BootState, ErrorPayload> {
    state
        .backend
        .set_entry_active(&id, active)
        .map_err(map_core_err)?;
    let updated = state.backend.read_state().map_err(map_core_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn delete_entry(
    app: AppHandle<Wry>,
    state: State<AppState>,
    id: String,
    force: bool,
) -> Result<BootState, ErrorPayload> {
    let cur_settings = snapshot_settings(&state);
    settings::maybe_auto_backup(&app, &cur_settings, state.backend.as_ref(), "delete");
    state
        .backend
        .delete_entry(&id, force)
        .map_err(map_core_err)?;
    let updated = state.backend.read_state().map_err(map_core_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_timeout_seconds(
    app: AppHandle<Wry>,
    state: State<AppState>,
    seconds: u16,
) -> Result<BootState, ErrorPayload> {
    state.backend.set_timeout(seconds).map_err(map_core_err)?;
    let updated = state.backend.read_state().map_err(map_core_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn reboot_to_firmware(state: State<AppState>) -> Result<(), ErrorPayload> {
    state.backend.reboot_to_firmware().map_err(map_core_err)
}

#[tauri::command]
fn set_grub_mode(
    state: State<AppState>,
    pure_single_os: bool,
) -> Result<GrubStatus, ErrorPayload> {
    state
        .backend
        .set_grub_mode(pure_single_os)
        .map_err(map_core_err)
}

#[tauri::command]
fn set_rtc_mode(state: State<AppState>, mode: RtcMode) -> Result<RtcStatus, ErrorPayload> {
    state.backend.set_rtc_mode(mode).map_err(map_core_err)
}

#[tauri::command]
fn set_fast_startup(
    state: State<AppState>,
    enabled: bool,
) -> Result<FastStartupStatus, ErrorPayload> {
    state
        .backend
        .set_fast_startup(enabled)
        .map_err(map_core_err)
}

#[tauri::command]
fn export_backup(state: State<AppState>) -> Result<BackupPayload, ErrorPayload> {
    let st = state.backend.read_state().map_err(map_core_err)?;
    Ok(create_backup(&st))
}

#[tauri::command]
fn save_backup_file(state: State<AppState>, path: String) -> Result<BackupPayload, ErrorPayload> {
    let st = state.backend.read_state().map_err(map_core_err)?;
    let payload = create_backup(&st);
    let json = serde_json::to_string_pretty(&payload).map_err(|e| map_plain_err("json_error", e))?;
    std::fs::write(&path, json).map_err(|e| map_plain_err("io_error", e))?;
    Ok(payload)
}

#[tauri::command]
fn diff_backup_payload(
    state: State<AppState>,
    payload: BackupPayload,
) -> Result<BackupDiff, ErrorPayload> {
    let st = state.backend.read_state().map_err(map_core_err)?;
    Ok(diff_backup(&st, &payload))
}

#[tauri::command]
fn restore_backup_payload(
    app: AppHandle<Wry>,
    state: State<AppState>,
    payload: BackupPayload,
    dry_run: bool,
) -> Result<RestoreResult, ErrorPayload> {
    if !dry_run {
        let cur_settings = snapshot_settings(&state);
        settings::maybe_auto_backup(&app, &cur_settings, state.backend.as_ref(), "restore");
    }
    let res = state
        .backend
        .restore_backup(&payload, dry_run)
        .map_err(map_core_err)?;
    if !dry_run {
        tray::refresh_tray_from_backend(&app, state.backend.as_ref());
    }
    Ok(res)
}

#[tauri::command]
fn generate_sudoers_rule(user: Option<String>) -> Result<String, ErrorPayload> {
    let u = user
        .or_else(|| std::env::var("USER").ok())
        .unwrap_or_else(|| "andy".to_string());
    generate_sudoers(&u).map_err(map_core_err)
}

#[tauri::command]
fn get_settings(app: AppHandle<Wry>, state: State<AppState>) -> AppSettings {
    let loaded = settings::load_settings(&app);
    if let Ok(mut guard) = state.settings.write() {
        *guard = loaded.clone();
    }
    loaded
}

#[tauri::command]
fn save_settings(
    app: AppHandle<Wry>,
    state: State<AppState>,
    mut new_settings: AppSettings,
) -> Result<AppSettings, ErrorPayload> {
    let prev = snapshot_settings(&state);
    if prev.launch_at_startup != new_settings.launch_at_startup
        || (new_settings.launch_at_startup && prev.start_minimized != new_settings.start_minimized)
    {
        settings::apply_autostart(new_settings.launch_at_startup, new_settings.start_minimized)
            .map_err(|e| map_plain_err("autostart_error", e))?;
        new_settings.launch_at_startup = settings::query_autostart();
    }
    settings::persist_settings(&app, &new_settings)
        .map_err(|e| map_plain_err("settings_error", e))?;
    if let Ok(mut guard) = state.settings.write() {
        *guard = new_settings.clone();
    }
    Ok(new_settings)
}

#[tauri::command]
fn reset_settings(
    app: AppHandle<Wry>,
    state: State<AppState>,
) -> Result<AppSettings, ErrorPayload> {
    let prev = snapshot_settings(&state);
    if prev.launch_at_startup {
        let _ = settings::apply_autostart(false, false);
    }
    let defaults = AppSettings::default();
    settings::persist_settings(&app, &defaults).map_err(|e| map_plain_err("settings_error", e))?;
    if let Ok(mut guard) = state.settings.write() {
        *guard = defaults.clone();
    }
    Ok(defaults)
}

#[tauri::command]
fn get_app_info(app: AppHandle<Wry>) -> AppInfo {
    settings::get_app_info(&app)
}

#[tauri::command]
fn list_auto_backups(app: AppHandle<Wry>, state: State<AppState>) -> Vec<AutoBackupItem> {
    let cur = snapshot_settings(&state);
    settings::list_backups(&app, &cur)
}

#[tauri::command]
fn run_quick_backup(
    app: AppHandle<Wry>,
    state: State<AppState>,
) -> Result<QuickBackupResult, ErrorPayload> {
    let cur = snapshot_settings(&state);
    settings::run_quick_backup(&app, &cur, state.backend.as_ref())
        .map_err(|e| map_plain_err("backup_error", e))
}

#[tauri::command]
fn open_backup_folder(app: AppHandle<Wry>, state: State<AppState>) -> Result<(), ErrorPayload> {
    let cur = snapshot_settings(&state);
    let dir = settings::effective_backup_dir(&app, &cur);
    settings::open_path_in_file_manager(&dir).map_err(|e| map_plain_err("io_error", e))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), ErrorPayload> {
    settings::open_external_url(&url).map_err(|e| map_plain_err("invalid_url", e))
}

#[tauri::command]
fn get_cli_status() -> CliStatus {
    settings::get_cli_status()
}

#[tauri::command]
fn install_cli_to_path() -> Result<CliStatus, ErrorPayload> {
    settings::install_cli_to_path().map_err(|e| map_plain_err("cli_install_error", e))
}

#[tauri::command]
fn relaunch_elevated(app: AppHandle<Wry>) -> Result<(), ErrorPayload> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let exe = std::env::current_exe().map_err(|e| map_plain_err("io_error", e))?;
        let verb: Vec<u16> = std::ffi::OsStr::new("runas")
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let file: Vec<u16> = exe
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let ret = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };
        if (ret as isize) <= 32 {
            return Err(map_plain_err(
                "elevation_cancelled",
                format!(
                    "未能启动管理员提权窗口（可能已取消 UAC 授权，错误码 {}）",
                    ret as isize
                ),
            ));
        }
        app.exit(0);
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err(map_plain_err(
            "unsupported",
            "当前系统支持按需提权，无需以管理员身份重启整个应用",
        ))
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let backend = create_backend();
    let backend_for_setup = Arc::clone(&backend);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            backend,
            settings: RwLock::new(AppSettings::default()),
        })
        .setup(move |app| {
            let loaded = settings::load_settings(app.handle());
            let launched_minimized = std::env::args().any(|a| a == "--minimized");
            if let Some(st) = app.try_state::<AppState>() {
                if let Ok(mut guard) = st.settings.write() {
                    *guard = loaded.clone();
                }
            }
            tray::setup_tray(app.handle(), backend_for_setup)?;
            if launched_minimized && loaded.start_minimized {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let close_to_tray = window
                    .app_handle()
                    .try_state::<AppState>()
                    .map(|st| snapshot_settings(&st).close_to_tray)
                    .unwrap_or(true);
                if close_to_tray && window.app_handle().tray_by_id(tray::TRAY_ID).is_some() {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_boot_state,
            diagnose,
            set_boot_next,
            clear_boot_next,
            set_boot_order,
            set_entry_active,
            delete_entry,
            set_timeout_seconds,
            reboot_to_firmware,
            set_grub_mode,
            set_rtc_mode,
            set_fast_startup,
            export_backup,
            save_backup_file,
            diff_backup_payload,
            restore_backup_payload,
            generate_sudoers_rule,
            get_settings,
            save_settings,
            reset_settings,
            get_app_info,
            list_auto_backups,
            run_quick_backup,
            open_backup_folder,
            open_external_url,
            get_cli_status,
            install_cli_to_path,
            relaunch_elevated,
        ])
        .run(tauri::generate_context!())
        .expect("error while running BootPilot Tauri application");
}
