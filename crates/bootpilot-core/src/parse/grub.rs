use crate::model::{GrubMode, GrubStatus};

/// Parse `/etc/default/grub` and classify its dual-boot behavior.
pub fn parse_grub_config(content: &str) -> GrubStatus {
    let mut timeout_style = None;
    let mut timeout = None;
    let mut disable_os_prober = None;

    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some((key, val)) = line.split_once('=') {
            let k = key.trim();
            let v = val.trim().trim_matches('"').trim_matches('\'').to_string();
            match k {
                "GRUB_TIMEOUT_STYLE" => timeout_style = Some(v),
                "GRUB_TIMEOUT" => timeout = Some(v),
                "GRUB_DISABLE_OS_PROBER" => disable_os_prober = Some(v),
                _ => {}
            }
        }
    }

    let is_pure = timeout_style.as_deref() == Some("hidden")
        && timeout.as_deref() == Some("0")
        && disable_os_prober.as_deref() == Some("true");

    let is_menu = timeout_style.as_deref() == Some("menu")
        && timeout.as_deref().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0) > 0
        && disable_os_prober.as_deref() == Some("false");

    let mode = if is_pure {
        GrubMode::PureSingleOs
    } else if is_menu {
        GrubMode::DualBootMenu
    } else {
        GrubMode::Custom
    };

    let detail = match mode {
        GrubMode::PureSingleOs => "Pure single-OS direct boot (os-prober disabled, 0s hidden menu)".to_string(),
        GrubMode::DualBootMenu => "Dual-boot GRUB menu enabled (os-prober active)".to_string(),
        GrubMode::Custom => format!(
            "Custom GRUB settings (style={}, timeout={}, os-prober={})",
            timeout_style.as_deref().unwrap_or("unset"),
            timeout.as_deref().unwrap_or("unset"),
            disable_os_prober.as_deref().unwrap_or("commented/auto"),
        ),
        GrubMode::NotApplicable => "GRUB not applicable".to_string(),
    };

    GrubStatus {
        available: true,
        mode,
        timeout_style,
        timeout,
        disable_os_prober,
        detail,
    }
}

/// Non-destructively update `/etc/default/grub` for either Pure Single-OS direct boot
/// (`pure_single_os = true`) or Dual-Boot GRUB menu (`pure_single_os = false`).
/// Preserves existing unrelated lines and comments.
pub fn apply_grub_mode(content: &str, pure_single_os: bool) -> String {
    let target_style = if pure_single_os { "hidden" } else { "menu" };
    let target_timeout = if pure_single_os { "0" } else { "10" };
    let target_os_prober = if pure_single_os { "true" } else { "false" };

    let mut has_style = false;
    let mut has_timeout = false;
    let mut has_os_prober = false;

    let mut out_lines: Vec<String> = Vec::new();
    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        let uncommented = trimmed.strip_prefix('#').map(str::trim).unwrap_or(trimmed);

        if let Some((k, _)) = uncommented.split_once('=') {
            let key = k.trim();
            if key == "GRUB_TIMEOUT_STYLE"
                && (!trimmed.starts_with('#') || trimmed.starts_with("#GRUB_TIMEOUT_STYLE="))
                && !has_style
            {
                out_lines.push(format!("GRUB_TIMEOUT_STYLE={target_style}"));
                has_style = true;
                continue;
            } else if key == "GRUB_TIMEOUT"
                && (!trimmed.starts_with('#') || trimmed.starts_with("#GRUB_TIMEOUT="))
                && !has_timeout
            {
                out_lines.push(format!("GRUB_TIMEOUT={target_timeout}"));
                has_timeout = true;
                continue;
            } else if key == "GRUB_DISABLE_OS_PROBER"
                && (!trimmed.starts_with('#') || trimmed.starts_with("#GRUB_DISABLE_OS_PROBER="))
                && !has_os_prober
            {
                out_lines.push(format!("GRUB_DISABLE_OS_PROBER={target_os_prober}"));
                has_os_prober = true;
                continue;
            }
        }

        out_lines.push(raw_line.to_string());
    }

    if !has_style {
        out_lines.push(format!("GRUB_TIMEOUT_STYLE={target_style}"));
    }
    if !has_timeout {
        out_lines.push(format!("GRUB_TIMEOUT={target_timeout}"));
    }
    if !has_os_prober {
        out_lines.push(format!("GRUB_DISABLE_OS_PROBER={target_os_prober}"));
    }

    let mut res = out_lines.join("\n");
    if content.ends_with('\n') || !res.ends_with('\n') {
        res.push('\n');
    }
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_10_10_10_6_GRUB: &str = r#"# If you change this file, run 'update-grub' afterwards to update
GRUB_DEFAULT=0
GRUB_TIMEOUT_STYLE=hidden
GRUB_TIMEOUT=0
GRUB_DISTRIBUTOR=`( . /etc/os-release; echo ${NAME:-Ubuntu} ) 2>/dev/null || echo Ubuntu`
GRUB_CMDLINE_LINUX_DEFAULT="quiet splash"
GRUB_CMDLINE_LINUX=""

# If your computer has multiple operating systems installed...
#GRUB_DISABLE_OS_PROBER=false
"#;

    #[test]
    fn parses_10_10_10_6_grub_as_custom_and_applies_pure_and_menu() {
        let initial = parse_grub_config(SAMPLE_10_10_10_6_GRUB);
        assert_eq!(initial.mode, GrubMode::Custom);
        assert_eq!(initial.timeout_style.as_deref(), Some("hidden"));
        assert_eq!(initial.timeout.as_deref(), Some("0"));
        assert_eq!(initial.disable_os_prober, None);

        let pure = apply_grub_mode(SAMPLE_10_10_10_6_GRUB, true);
        let pure_status = parse_grub_config(&pure);
        assert_eq!(pure_status.mode, GrubMode::PureSingleOs);
        assert!(pure.contains("GRUB_CMDLINE_LINUX_DEFAULT=\"quiet splash\""));
        assert!(pure.contains("# If your computer has multiple operating systems installed..."));
        // Idempotent
        assert_eq!(apply_grub_mode(&pure, true), pure);

        let menu = apply_grub_mode(&pure, false);
        let menu_status = parse_grub_config(&menu);
        assert_eq!(menu_status.mode, GrubMode::DualBootMenu);
        assert_eq!(menu_status.timeout.as_deref(), Some("10"));
        assert_eq!(menu_status.disable_os_prober.as_deref(), Some("false"));
    }
}
