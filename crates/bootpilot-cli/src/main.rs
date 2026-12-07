use bootpilot_core::backup::{create_backup, diff_backup, resolve_target, validate_boot_id};
use bootpilot_core::platform::linux::generate_sudoers;
use bootpilot_core::{
    create_backend, BackupPayload, BootBackend, BootState, DiagnosticReport, GrubStatus,
    HealthStatus, OsBootError, RtcMode, RtcStatus,
};
use clap::{Parser, Subcommand, ValueEnum};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, ExitCode};

#[derive(Debug, Parser)]
#[command(
    name = "bootpilot",
    version,
    about = "BootPilot — Motherboard UEFI NVRAM Dual-Boot Manager & OS Switcher"
)]
struct Cli {
    /// Emit machine-readable JSON output
    #[arg(long, global = true)]
    json: bool,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Show current, next, and default UEFI boot status
    Status,
    /// List all motherboard UEFI boot entries
    List,
    /// Set one-shot BootNext to a target (e.g. win, ubuntu, 0003) and optionally reboot
    Next {
        target: String,
        #[arg(long)]
        reboot: bool,
    },
    /// Clear pending one-shot BootNext
    ClearNext,
    /// Set the permanent default OS (moves target to the front of BootOrder)
    Default { target: String },
    /// Set full UEFI BootOrder explicitly (e.g. bootpilot order 0000 0003 0001)
    Order { ids: Vec<String> },
    /// Reboot into motherboard UEFI Firmware Settings (BIOS)
    Bios {
        #[arg(long)]
        reboot: bool,
    },
    /// Enable a UEFI boot entry (set LOAD_OPTION_ACTIVE)
    Enable { id: String },
    /// Disable a UEFI boot entry (clear LOAD_OPTION_ACTIVE)
    Disable { id: String },
    /// Delete a UEFI boot entry (refuses BootCurrent unless --force)
    Delete {
        id: String,
        #[arg(long)]
        force: bool,
    },
    /// Set UEFI firmware boot menu timeout in seconds
    Timeout { seconds: u16 },
    /// Export motherboard UEFI NVRAM configuration to a JSON backup file
    Backup { path: PathBuf },
    /// Restore missing UEFI boot entries/order from a JSON backup file
    Restore {
        path: PathBuf,
        #[arg(long)]
        dry_run: bool,
    },
    /// Run full EFI, GRUB, clock, Fast Startup, and privilege diagnostics
    Doctor,
    /// Inspect or configure Ubuntu GRUB mode (Pure Single-OS vs Dual-Boot Menu)
    Grub {
        #[arg(value_enum)]
        action: GrubAction,
    },
    /// Inspect or configure hardware RTC clock mode (UTC vs LocalTime)
    Rtc {
        #[arg(value_enum)]
        action: RtcAction,
    },
    /// Inspect or configure Windows Fast Startup (HiberbootEnabled)
    FastStartup {
        #[arg(value_enum)]
        action: FastStartupAction,
    },
    /// Print or install minimal passwordless sudoers rule on Linux
    InstallSudoers {
        #[arg(long)]
        user: Option<String>,
        #[arg(long)]
        apply: bool,
    },
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum GrubAction {
    Status,
    Pure,
    Menu,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum RtcAction {
    Status,
    Utc,
    Local,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum FastStartupAction {
    Status,
    Disable,
    Enable,
}

#[derive(Serialize)]
struct ActionMessage<T: Serialize> {
    ok: bool,
    message: String,
    data: T,
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    let json_mode = cli.json;
    let backend = create_backend();

    match run(&cli, backend.as_ref()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(err) => {
            if json_mode {
                let payload = err.to_payload();
                let err_json = serde_json::json!({
                    "ok": false,
                    "code": payload.code,
                    "error": payload.message,
                    "recoverable": payload.recoverable,
                    "hint": payload.hint,
                });
                eprintln!("{}", serde_json::to_string_pretty(&err_json).unwrap_or_default());
            } else {
                eprintln!("Error: {err}");
            }
            ExitCode::FAILURE
        }
    }
}

fn run(cli: &Cli, backend: &dyn BootBackend) -> bootpilot_core::Result<()> {
    match &cli.command {
        Commands::Status => {
            let state = backend.read_state()?;
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&state)?);
            } else {
                print_status(&state);
            }
        }
        Commands::List => {
            let state = backend.read_state()?;
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&state.entries)?);
            } else {
                print_entries(&state);
            }
        }
        Commands::Next { target, reboot } => {
            let state = backend.read_state()?;
            let entry = resolve_target(&state, target)?.clone();
            backend.set_boot_next(&entry.id)?;
            if *reboot {
                backend.reboot_now()?;
            }
            let updated = backend.read_state()?;
            if cli.json {
                let msg = ActionMessage {
                    ok: true,
                    message: format!("BootNext set to {} ({})", entry.id, entry.label),
                    data: updated,
                };
                println!("{}", serde_json::to_string_pretty(&msg)?);
            } else {
                println!(
                    "BootNext set to Boot{} ({}){}",
                    entry.id,
                    entry.label,
                    if *reboot { " — rebooting now" } else { "" }
                );
            }
        }
        Commands::ClearNext => {
            backend.clear_boot_next()?;
            let updated = backend.read_state()?;
            if cli.json {
                let msg = ActionMessage {
                    ok: true,
                    message: "Cleared BootNext".to_string(),
                    data: updated,
                };
                println!("{}", serde_json::to_string_pretty(&msg)?);
            } else {
                println!("Cleared pending BootNext.");
            }
        }
        Commands::Default { target } => {
            let state = backend.read_state()?;
            let entry = resolve_target(&state, target)?.clone();
            let mut new_order = vec![entry.id.clone()];
            for id in &state.boot_order {
                if id != &entry.id {
                    new_order.push(id.clone());
                }
            }
            backend.set_boot_order(&new_order)?;
            let updated = backend.read_state()?;
            if cli.json {
                let msg = ActionMessage {
                    ok: true,
                    message: format!("Default boot OS set to {} ({})", entry.id, entry.label),
                    data: updated,
                };
                println!("{}", serde_json::to_string_pretty(&msg)?);
            } else {
                println!(
                    "Default boot set to Boot{} ({}). BootOrder: {}",
                    entry.id,
                    entry.label,
                    updated.boot_order.join(", ")
                );
            }
        }
        Commands::Order { ids } => {
            if ids.is_empty() {
                return Err(OsBootError::ParseError(
                    "Provide at least one 4-hex-digit Boot ID".to_string(),
                ));
            }
            let mut norm = Vec::with_capacity(ids.len());
            for id in ids {
                norm.push(validate_boot_id(id)?);
            }
            backend.set_boot_order(&norm)?;
            let updated = backend.read_state()?;
            if cli.json {
                let msg = ActionMessage {
                    ok: true,
                    message: format!("Updated BootOrder: {}", updated.boot_order.join(",")),
                    data: updated,
                };
                println!("{}", serde_json::to_string_pretty(&msg)?);
            } else {
                println!("Updated BootOrder: {}", updated.boot_order.join(", "));
            }
        }
        Commands::Bios { reboot } => {
            let state = backend.read_state()?;
            if *reboot {
                backend.reboot_to_firmware()?;
                if cli.json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&ActionMessage {
                            ok: true,
                            message: "Rebooting into UEFI Firmware Settings".to_string(),
                            data: state,
                        })?
                    );
                } else {
                    println!("Rebooting into motherboard UEFI Firmware Settings...");
                }
            } else if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: "Dry check: pass --reboot to enter UEFI Firmware Settings".to_string(),
                        data: state,
                    })?
                );
            } else {
                println!(
                    "Firmware setup reboot supported: {}. Re-run with `bootpilot bios --reboot` to restart into BIOS/UEFI.",
                    state.firmware_reboot_supported
                );
            }
        }
        Commands::Enable { id } => {
            let norm = validate_boot_id(id)?;
            backend.set_entry_active(&norm, true)?;
            if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: format!("Enabled Boot{norm}"),
                        data: backend.read_state()?,
                    })?
                );
            } else {
                println!("Enabled Boot{norm}.");
            }
        }
        Commands::Disable { id } => {
            let norm = validate_boot_id(id)?;
            backend.set_entry_active(&norm, false)?;
            if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: format!("Disabled Boot{norm}"),
                        data: backend.read_state()?,
                    })?
                );
            } else {
                println!("Disabled Boot{norm}.");
            }
        }
        Commands::Delete { id, force } => {
            let norm = validate_boot_id(id)?;
            backend.delete_entry(&norm, *force)?;
            if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: format!("Deleted Boot{norm}"),
                        data: backend.read_state()?,
                    })?
                );
            } else {
                println!("Deleted Boot{norm}.");
            }
        }
        Commands::Timeout { seconds } => {
            backend.set_timeout(*seconds)?;
            if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: format!("Set UEFI timeout to {seconds}s"),
                        data: backend.read_state()?,
                    })?
                );
            } else {
                println!("UEFI timeout set to {seconds}s.");
            }
        }
        Commands::Backup { path } => {
            let state = backend.read_state()?;
            let payload = create_backup(&state);
            let json = serde_json::to_string_pretty(&payload)?;
            if let Some(parent) = path.parent() {
                if !parent.as_os_str().is_empty() {
                    fs::create_dir_all(parent)?;
                }
            }
            fs::write(path, json)?;
            if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: format!("Saved backup to {}", path.display()),
                        data: payload,
                    })?
                );
            } else {
                println!(
                    "Saved UEFI NVRAM backup ({} entries) to {}",
                    payload.entries.len(),
                    path.display()
                );
            }
        }
        Commands::Restore { path, dry_run } => {
            let raw = fs::read_to_string(path)?;
            let payload: BackupPayload = serde_json::from_str(&raw)?;
            let current = backend.read_state()?;
            let diff = diff_backup(&current, &payload);
            let res = backend.restore_backup(&payload, *dry_run)?;
            if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&serde_json::json!({
                        "ok": true,
                        "diff": diff,
                        "result": res,
                    }))?
                );
            } else {
                println!(
                    "{}Restore summary: restored={:?}, skipped={:?}, order_updated={}",
                    if *dry_run { "[DRY RUN] " } else { "" },
                    res.restored_ids,
                    res.skipped_ids,
                    res.order_updated
                );
                for w in &res.warnings {
                    println!("  Warning: {w}");
                }
            }
        }
        Commands::Doctor => {
            let report = backend.diagnose()?;
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&report)?);
            } else {
                print_doctor(&report);
            }
        }
        Commands::Grub { action } => {
            let status: GrubStatus = match action {
                GrubAction::Status => backend.get_grub_status()?,
                GrubAction::Pure => backend.set_grub_mode(true)?,
                GrubAction::Menu => backend.set_grub_mode(false)?,
            };
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&status)?);
            } else {
                println!("GRUB available: {} | Mode: {:?}", status.available, status.mode);
                println!("  {}", status.detail);
            }
        }
        Commands::Rtc { action } => {
            let status: RtcStatus = match action {
                RtcAction::Status => backend.get_rtc_status()?,
                RtcAction::Utc => backend.set_rtc_mode(RtcMode::Utc)?,
                RtcAction::Local => backend.set_rtc_mode(RtcMode::LocalTime)?,
            };
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&status)?);
            } else {
                println!("RTC supported: {} | Mode: {:?}", status.supported, status.mode);
                println!("  {}", status.detail);
            }
        }
        Commands::FastStartup { action } => {
            let status = match action {
                FastStartupAction::Status => backend.get_fast_startup_status()?,
                FastStartupAction::Disable => backend.set_fast_startup(false)?,
                FastStartupAction::Enable => backend.set_fast_startup(true)?,
            };
            if cli.json {
                println!("{}", serde_json::to_string_pretty(&status)?);
            } else {
                println!(
                    "Fast Startup supported: {} | Enabled: {:?}",
                    status.supported, status.enabled
                );
                println!("  {}", status.detail);
            }
        }
        Commands::InstallSudoers { user, apply } => {
            let target_user = user
                .clone()
                .or_else(|| std::env::var("SUDO_USER").ok())
                .or_else(|| std::env::var("USER").ok())
                .unwrap_or_else(|| "andy".to_string());
            let rule = generate_sudoers(&target_user)?;
            if *apply {
                if !cfg!(target_os = "linux") {
                    return Err(OsBootError::Unsupported(
                        "--apply is only supported on Linux".to_string(),
                    ));
                }
                let dest = "/etc/sudoers.d/bootpilot";
                let tmp = std::env::temp_dir().join(format!("bootpilot-sudoers-{}", std::process::id()));
                fs::write(&tmp, &rule)?;
                let check = Command::new("visudo").arg("-cf").arg(&tmp).output()?;
                if !check.status.success() {
                    let _ = fs::remove_file(&tmp);
                    return Err(OsBootError::CommandFailed {
                        cmd: "visudo -cf".to_string(),
                        message: String::from_utf8_lossy(&check.stderr).trim().to_string(),
                    });
                }
                let install_out = Command::new("install")
                    .args(["-m", "0440", &tmp.to_string_lossy(), dest])
                    .output()?;
                let _ = fs::remove_file(&tmp);
                if !install_out.status.success() {
                    return Err(OsBootError::ElevationRequired(format!(
                        "Run with sudo: sudo bootpilot install-sudoers --user {target_user} --apply"
                    )));
                }
                if cli.json {
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&ActionMessage {
                            ok: true,
                            message: format!("Installed {dest} for user {target_user}"),
                            data: rule,
                        })?
                    );
                } else {
                    println!("Installed {dest} (visudo validated) for user {target_user}.");
                }
            } else if cli.json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&ActionMessage {
                        ok: true,
                        message: "Generated sudoers rule (pass --apply as root to install)".to_string(),
                        data: rule,
                    })?
                );
            } else {
                println!("{rule}");
            }
        }
    }
    Ok(())
}

fn print_status(state: &BootState) {
    let label_for = |id: &str| -> String {
        state
            .find_entry(id)
            .map(|e| format!("Boot{} ({})", e.id, e.label))
            .unwrap_or_else(|| format!("Boot{id}"))
    };

    println!(
        "BootPilot [{}] | host={} | mock={}",
        state.backend_name, state.host_os, state.is_mock
    );
    println!(
        "  Current : {}",
        state
            .boot_current
            .as_deref()
            .map(label_for)
            .unwrap_or_else(|| "Unknown".to_string())
    );
    println!(
        "  Default : {}",
        state
            .default_boot_id()
            .map(label_for)
            .unwrap_or_else(|| "None".to_string())
    );
    println!(
        "  BootNext: {}",
        state
            .boot_next
            .as_deref()
            .map(label_for)
            .unwrap_or_else(|| "None (normal boot)".to_string())
    );
    println!(
        "  Timeout : {}s | Firmware setup reboot: {}",
        state
            .timeout_seconds
            .map(|t| t.to_string())
            .unwrap_or_else(|| "?".to_string()),
        state.firmware_reboot_supported
    );
    println!("  Order   : {}", state.boot_order.join(" -> "));
}

fn print_entries(state: &BootState) {
    println!(
        "{:<6} {:<7} {:<10} {:<12} {:<28} Path / Device",
        "ID", "Active", "Kind", "Health", "Label"
    );
    println!("{}", "-".repeat(92));
    for e in &state.entries {
        let mark = if state.boot_current.as_deref() == Some(e.id.as_str()) {
            "*"
        } else {
            " "
        };
        let health = match e.health {
            HealthStatus::Healthy => "healthy",
            HealthStatus::OrphanedPartition => "ORPHANED",
            HealthStatus::MissingEfiFile => "MISSING_EFI",
            HealthStatus::Unverified => "unverified",
            HealthStatus::HardwareDevice => "hardware",
        };
        let target = e
            .efi_path
            .as_deref()
            .or(e.raw_device_path.as_deref())
            .unwrap_or("-");
        println!(
            "{}{:<5} {:<7} {:<10} {:<12} {:<28} {}",
            mark,
            e.id,
            if e.active { "yes" } else { "no" },
            e.os_kind.display_name(),
            health,
            e.label,
            target
        );
    }
}

fn print_doctor(report: &DiagnosticReport) {
    print_status(&report.state);
    println!();
    println!(
        "EFI Health: healthy={}, orphaned={}, missing_efi={}",
        report.healthy_count, report.orphaned_count, report.missing_efi_count
    );
    println!("GRUB      : {:?}", report.grub.mode);
    println!("RTC Clock : {:?}", report.rtc.mode);
    println!(
        "FastBoot  : supported={}, enabled={:?}",
        report.fast_startup.supported, report.fast_startup.enabled
    );
    println!("Privilege : {}", report.privilege.detail);
    if !report.issues.is_empty() {
        println!("\nIssues / Recommendations:");
        for issue in &report.issues {
            println!("  - {issue}");
        }
    } else {
        println!("\nAll checks look healthy.");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cli_subcommands() {
        let cli = Cli::try_parse_from(["bootpilot", "--json", "next", "win", "--reboot"]).unwrap();
        assert!(cli.json);
        match cli.command {
            Commands::Next { target, reboot } => {
                assert_eq!(target, "win");
                assert!(reboot);
            }
            _ => panic!("expected Next"),
        }

        let cli2 = Cli::try_parse_from(["bootpilot", "order", "0003", "0000"]).unwrap();
        match cli2.command {
            Commands::Order { ids } => assert_eq!(ids, vec!["0003", "0000"]),
            _ => panic!("expected Order"),
        }
    }
}
