mod tray;

use bootpilot_core::backup::{create_backup, diff_backup};
use bootpilot_core::platform::linux::generate_sudoers;
use bootpilot_core::{
    create_backend, BackupDiff, BackupPayload, BootBackend, BootState, DiagnosticReport,
    FastStartupStatus, GrubStatus, RestoreResult, RtcMode, RtcStatus,
};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State, WindowEvent, Wry};

struct AppState {
    backend: Arc<dyn BootBackend>,
}

fn map_err<E: std::fmt::Display>(err: E) -> String {
    err.to_string()
}

#[tauri::command]
fn get_boot_state(state: State<AppState>) -> Result<BootState, String> {
    state.backend.read_state().map_err(map_err)
}

#[tauri::command]
fn diagnose(state: State<AppState>) -> Result<DiagnosticReport, String> {
    state.backend.diagnose().map_err(map_err)
}

#[tauri::command]
fn set_boot_next(
    app: AppHandle<Wry>,
    state: State<AppState>,
    id: String,
    reboot: bool,
) -> Result<BootState, String> {
    state.backend.set_boot_next(&id).map_err(map_err)?;
    if reboot {
        state.backend.reboot_now().map_err(map_err)?;
    }
    let updated = state.backend.read_state().map_err(map_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn clear_boot_next(app: AppHandle<Wry>, state: State<AppState>) -> Result<BootState, String> {
    state.backend.clear_boot_next().map_err(map_err)?;
    let updated = state.backend.read_state().map_err(map_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_boot_order(
    app: AppHandle<Wry>,
    state: State<AppState>,
    ids: Vec<String>,
) -> Result<BootState, String> {
    state.backend.set_boot_order(&ids).map_err(map_err)?;
    let updated = state.backend.read_state().map_err(map_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_entry_active(
    app: AppHandle<Wry>,
    state: State<AppState>,
    id: String,
    active: bool,
) -> Result<BootState, String> {
    state.backend.set_entry_active(&id, active).map_err(map_err)?;
    let updated = state.backend.read_state().map_err(map_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn delete_entry(
    app: AppHandle<Wry>,
    state: State<AppState>,
    id: String,
    force: bool,
) -> Result<BootState, String> {
    state.backend.delete_entry(&id, force).map_err(map_err)?;
    let updated = state.backend.read_state().map_err(map_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_timeout_seconds(
    app: AppHandle<Wry>,
    state: State<AppState>,
    seconds: u16,
) -> Result<BootState, String> {
    state.backend.set_timeout(seconds).map_err(map_err)?;
    let updated = state.backend.read_state().map_err(map_err)?;
    tray::refresh_tray(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn reboot_to_firmware(state: State<AppState>) -> Result<(), String> {
    state.backend.reboot_to_firmware().map_err(map_err)
}

#[tauri::command]
fn set_grub_mode(state: State<AppState>, pure_single_os: bool) -> Result<GrubStatus, String> {
    state.backend.set_grub_mode(pure_single_os).map_err(map_err)
}

#[tauri::command]
fn set_rtc_mode(state: State<AppState>, mode: RtcMode) -> Result<RtcStatus, String> {
    state.backend.set_rtc_mode(mode).map_err(map_err)
}

#[tauri::command]
fn set_fast_startup(state: State<AppState>, enabled: bool) -> Result<FastStartupStatus, String> {
    state.backend.set_fast_startup(enabled).map_err(map_err)
}

#[tauri::command]
fn export_backup(state: State<AppState>) -> Result<BackupPayload, String> {
    let st = state.backend.read_state().map_err(map_err)?;
    Ok(create_backup(&st))
}

#[tauri::command]
fn save_backup_file(state: State<AppState>, path: String) -> Result<BackupPayload, String> {
    let st = state.backend.read_state().map_err(map_err)?;
    let payload = create_backup(&st);
    let json = serde_json::to_string_pretty(&payload).map_err(map_err)?;
    std::fs::write(&path, json).map_err(map_err)?;
    Ok(payload)
}

#[tauri::command]
fn diff_backup_payload(
    state: State<AppState>,
    payload: BackupPayload,
) -> Result<BackupDiff, String> {
    let st = state.backend.read_state().map_err(map_err)?;
    Ok(diff_backup(&st, &payload))
}

#[tauri::command]
fn restore_backup_payload(
    app: AppHandle<Wry>,
    state: State<AppState>,
    payload: BackupPayload,
    dry_run: bool,
) -> Result<RestoreResult, String> {
    let res = state
        .backend
        .restore_backup(&payload, dry_run)
        .map_err(map_err)?;
    if !dry_run {
        tray::refresh_tray_from_backend(&app, state.backend.as_ref());
    }
    Ok(res)
}

#[tauri::command]
fn generate_sudoers_rule(user: Option<String>) -> Result<String, String> {
    let u = user
        .or_else(|| std::env::var("USER").ok())
        .unwrap_or_else(|| "andy".to_string());
    generate_sudoers(&u).map_err(map_err)
}

#[tauri::command]
fn relaunch_elevated(app: AppHandle<Wry>) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let exe = std::env::current_exe().map_err(map_err)?;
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
            return Err(format!(
                "未能启动管理员提权窗口（可能已取消 UAC 授权，错误码 {}）",
                ret as isize
            ));
        }
        app.exit(0);
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("当前系统支持按需提权，无需以管理员身份重启整个应用".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let backend = create_backend();
    let backend_for_setup = Arc::clone(&backend);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState { backend })
        .setup(move |app| {
            tray::setup_tray(app.handle(), backend_for_setup)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                // Keep tray icon alive when user closes the window
                if window.app_handle().tray_by_id(tray::TRAY_ID).is_some() {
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
            relaunch_elevated,
        ])
        .run(tauri::generate_context!())
        .expect("error while running BootPilot Tauri application");
}
