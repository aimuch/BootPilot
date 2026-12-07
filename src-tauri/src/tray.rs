use bootpilot_core::{BootBackend, BootState, OsBootError};
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime, Wry};

pub const TRAY_ID: &str = "main-tray";
pub const EVENT_STATE_CHANGED: &str = "bootpilot://state-changed";
pub const EVENT_TRAY_ERROR: &str = "bootpilot://tray-error";

pub fn setup_tray(app: &AppHandle<Wry>, backend: Arc<dyn BootBackend>) -> tauri::Result<()> {
    let state = backend.read_state().ok();
    let menu = build_tray_menu(app, state.as_ref())?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("BootPilot — 主板 UEFI 双系统切换")
        .show_menu_on_left_click(false);

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    let backend_for_menu = Arc::clone(&backend);
    builder
        .on_menu_event(move |app, event| {
            let id = event.id.as_ref();
            if id == "open_window" {
                show_main_window(app);
            } else if id == "quit" {
                app.exit(0);
            } else if id == "refresh_tray" {
                refresh_tray_from_backend(app, backend_for_menu.as_ref());
                let _ = app.emit(EVENT_STATE_CHANGED, "tray_refresh");
            } else if id == "clear_next" {
                match backend_for_menu.clear_boot_next() {
                    Ok(()) => {
                        refresh_tray_from_backend(app, backend_for_menu.as_ref());
                        let _ = app.emit(EVENT_STATE_CHANGED, "tray_clear_next");
                    }
                    Err(err) => {
                        notify_tray_error(app, &err);
                    }
                }
            } else if id == "reboot_firmware" {
                if let Err(err) = backend_for_menu.reboot_to_firmware() {
                    notify_tray_error(app, &err);
                }
            } else if let Some(boot_id) = id.strip_prefix("switch:") {
                match backend_for_menu
                    .set_boot_next(boot_id)
                    .and_then(|()| backend_for_menu.reboot_now())
                {
                    Ok(()) => {
                        refresh_tray_from_backend(app, backend_for_menu.as_ref());
                        let _ = app.emit(EVENT_STATE_CHANGED, "tray_switch");
                    }
                    Err(err) => {
                        notify_tray_error(app, &err);
                    }
                }
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

pub fn refresh_tray_from_backend(app: &AppHandle<Wry>, backend: &dyn BootBackend) {
    if let Ok(state) = backend.read_state() {
        refresh_tray(app, &state);
    }
}

pub fn refresh_tray(app: &AppHandle<Wry>, state: &BootState) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_tray_menu(app, Some(state)) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

fn notify_tray_error(app: &AppHandle<Wry>, err: &OsBootError) {
    show_main_window(app);
    let _ = app.emit(EVENT_TRAY_ERROR, err.to_payload());
}

fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn build_tray_menu(app: &AppHandle<Wry>, state: Option<&BootState>) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;

    if let Some(st) = state {
        let cur_label = st
            .boot_current
            .as_deref()
            .and_then(|id| st.find_entry(id))
            .map(|e| format!("{} (Boot{})", e.label, e.id))
            .unwrap_or_else(|| "未知".to_string());
        let def_label = st
            .default_boot_id()
            .and_then(|id| st.find_entry(id))
            .map(|e| format!("{} (Boot{})", e.label, e.id))
            .unwrap_or_else(|| "未设置".to_string());

        let header = MenuItem::with_id(
            app,
            "status_header",
            format!("当前: {cur_label} | 默认: {def_label}"),
            false,
            None::<&str>,
        )?;
        menu.append(&header)?;

        if let Some(next_id) = &st.boot_next {
            let next_name = st
                .find_entry(next_id)
                .map(|e| e.label.as_str())
                .unwrap_or(next_id.as_str());
            let next_info = MenuItem::with_id(
                app,
                "next_header",
                format!("待生效 BootNext: {next_name} (Boot{next_id})"),
                false,
                None::<&str>,
            )?;
            let clear_item =
                MenuItem::with_id(app, "clear_next", "清除 BootNext 预约", true, None::<&str>)?;
            menu.append(&next_info)?;
            menu.append(&clear_item)?;
        }

        menu.append(&PredefinedMenuItem::separator(app)?)?;

        for entry in st.entries.iter().filter(|e| e.os_kind.is_os() && e.active) {
            let is_cur = st.boot_current.as_deref() == Some(entry.id.as_str());
            let title = if is_cur {
                format!("重启当前系统: {} (Boot{})", entry.label, entry.id)
            } else {
                format!("重启切换到: {} (Boot{})", entry.label, entry.id)
            };
            let item = MenuItem::with_id(
                app,
                format!("switch:{}", entry.id),
                title,
                true,
                None::<&str>,
            )?;
            menu.append(&item)?;
        }
    } else {
        let err_item = MenuItem::with_id(
            app,
            "status_err",
            "无法读取主板 UEFI 状态",
            false,
            None::<&str>,
        )?;
        menu.append(&err_item)?;
    }

    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "reboot_firmware",
        "重启进入 BIOS / UEFI 设置",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "open_window",
        "打开 BootPilot 主界面",
        true,
        None::<&str>,
    )?)?;
    menu.append(&MenuItem::with_id(
        app,
        "refresh_tray",
        "刷新主板状态",
        true,
        None::<&str>,
    )?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        "quit",
        "退出 BootPilot",
        true,
        None::<&str>,
    )?)?;

    Ok(menu)
}
