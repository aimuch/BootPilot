use crate::model::{BootEntry, HealthStatus, OsBootError, OsKind, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EfivarsParsed {
    pub boot_current: Option<String>,
    pub boot_next: Option<String>,
    pub timeout_seconds: Option<u16>,
    pub boot_order: Vec<String>,
    pub entries: Vec<BootEntry>,
}

/// Parse `efibootmgr -v` output into structured UEFI state.
pub fn parse_efibootmgr_v(output: &str) -> Result<EfivarsParsed> {
    let mut boot_current = None;
    let mut boot_next = None;
    let mut timeout_seconds = None;
    let mut boot_order = Vec::new();
    let mut entries: Vec<BootEntry> = Vec::new();

    for raw_line in output.lines() {
        let line = raw_line.trim_end();
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        if let Some(rest) = trimmed.strip_prefix("BootCurrent:") {
            let val = rest.trim();
            if val.len() == 4 && val.chars().all(|c| c.is_ascii_hexdigit()) {
                boot_current = Some(val.to_ascii_uppercase());
            }
            continue;
        }

        if let Some(rest) = trimmed.strip_prefix("BootNext:") {
            let val = rest.trim();
            if val.len() == 4 && val.chars().all(|c| c.is_ascii_hexdigit()) {
                boot_next = Some(val.to_ascii_uppercase());
            }
            continue;
        }

        if let Some(rest) = trimmed.strip_prefix("Timeout:") {
            let num_str = rest.split_whitespace().next().unwrap_or("");
            if let Ok(secs) = num_str.parse::<u16>() {
                timeout_seconds = Some(secs);
            }
            continue;
        }

        if let Some(rest) = trimmed.strip_prefix("BootOrder:") {
            boot_order = rest
                .split(',')
                .map(|s| s.trim().to_ascii_uppercase())
                .filter(|s| s.len() == 4 && s.chars().all(|c| c.is_ascii_hexdigit()))
                .collect();
            continue;
        }

        if let Some(dp_line) = trimmed.strip_prefix("dp:") {
            if let Some(last) = entries.last_mut() {
                if last.raw_device_path.is_none() {
                    last.raw_device_path = Some(dp_line.trim().to_string());
                }
            }
            continue;
        }

        if trimmed.starts_with("data:") {
            continue;
        }

        if let Some(entry) = parse_boot_entry_line(trimmed) {
            entries.push(entry);
        }
    }

    if entries.is_empty() && boot_order.is_empty() && boot_current.is_none() {
        return Err(OsBootError::ParseError(
            "Output did not contain recognizable efibootmgr fields".to_string(),
        ));
    }

    Ok(EfivarsParsed {
        boot_current,
        boot_next,
        timeout_seconds,
        boot_order,
        entries,
    })
}

fn parse_boot_entry_line(line: &str) -> Option<BootEntry> {
    let rest = line.strip_prefix("Boot")?;
    if rest.len() < 5 {
        return None;
    }
    let id_part = &rest[..4];
    if !id_part.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let id = id_part.to_ascii_uppercase();
    let after_id = &rest[4..];
    let (active, after_marker) = if let Some(s) = after_id.strip_prefix('*') {
        (true, s)
    } else {
        (false, after_id)
    };

    let after_marker = after_marker.trim_start();
    // efibootmgr -v separates label from device path with a tab, or spaces before HD(/BBS(/VenHw(/PciRoot(
    let (label, dp_opt) = if let Some((lbl, dp)) = after_marker.split_once('\t') {
        (lbl.trim().to_string(), Some(dp.trim()))
    } else if let Some(idx) = find_dp_start(after_marker) {
        (
            after_marker[..idx].trim().to_string(),
            Some(after_marker[idx..].trim()),
        )
    } else {
        (after_marker.trim().to_string(), None)
    };

    let (partition_number, partition_uuid, efi_path, raw_device_path) = match dp_opt {
        Some(dp) => {
            let (pnum, puuid) = extract_hd_gpt(dp);
            let epath = extract_file_path(dp);
            (pnum, puuid, epath, Some(dp.to_string()))
        }
        None => (None, None, None, None),
    };

    let os_kind = OsKind::classify(&label, efi_path.as_deref(), raw_device_path.as_deref());
    let health = if matches!(os_kind, OsKind::Optical | OsKind::Usb | OsKind::Network) {
        HealthStatus::HardwareDevice
    } else {
        HealthStatus::Unverified
    };

    Some(BootEntry {
        id,
        label,
        os_kind,
        active,
        partition_uuid,
        partition_number,
        efi_path,
        raw_device_path,
        raw_load_option_b64: None,
        health,
        health_detail: None,
    })
}

fn find_dp_start(s: &str) -> Option<usize> {
    ["HD(", "BBS(", "PciRoot(", "VenHw(", "Fv(", "MemoryMapped("]
        .iter()
        .filter_map(|pat| s.find(pat))
        .min()
}

fn extract_hd_gpt(dp: &str) -> (Option<u32>, Option<String>) {
    let Some(start) = dp.find("HD(") else {
        return (None, None);
    };
    let rest = &dp[start + 3..];
    let Some(end) = rest.find(')') else {
        return (None, None);
    };
    let inner = &rest[..end];
    let parts: Vec<&str> = inner.split(',').map(|p| p.trim()).collect();
    if parts.len() >= 3 && parts[1].eq_ignore_ascii_case("GPT") {
        let part_num = parts[0].parse::<u32>().ok();
        let uuid = parts[2].to_ascii_lowercase();
        (part_num, Some(uuid))
    } else if !parts.is_empty() {
        (parts[0].parse::<u32>().ok(), None)
    } else {
        (None, None)
    }
}

fn extract_file_path(dp: &str) -> Option<String> {
    // Handle `/File(\EFI\MICROSOFT\BOOT\BOOTMGFW.EFI)` followed optionally by trailing BCD hex data
    let idx = dp.find("/File(").or_else(|| dp.find("File("))?;
    let offset = if dp[idx..].starts_with("/File(") { 6 } else { 5 };
    let rest = &dp[idx + offset..];
    let end = rest.find(')')?;
    let path = rest[..end].trim();
    if path.is_empty() {
        None
    } else {
        Some(path.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_10_10_10_6: &str = r#"BootCurrent: 0000
Timeout: 1 seconds
BootOrder: 0000,0003,0001,0002,0004
Boot0000* Ubuntu	HD(1,GPT,1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb,0x800,0x100000)/File(\EFI\UBUNTU\SHIMX64.EFI)
      dp: 04 01 2a 00 01 00 00 00 / 7f ff 04 00
Boot0001* UEFI:CD/DVD Drive	BBS(129,,0x0)
      dp: 05 01 09 00 81 00 00 00 00 / 7f ff 04 00
Boot0002* UEFI:Removable Device	BBS(130,,0x0)
      dp: 05 01 09 00 82 00 00 00 00 / 7f ff 04 00
Boot0003* Windows Boot Manager	HD(1,GPT,e160335d-6994-4431-8561-48c7f9016b61,0x800,0x32000)/File(\EFI\MICROSOFT\BOOT\BOOTMGFW.EFI)57494e444f57530001000000
      dp: 04 01 2a 00 01 00 00 00 / 7f ff 04 00
    data: 57 49 4e 44
Boot0004* UEFI:Network Device	BBS(131,,0x0)
      dp: 05 01 09 00 83 00 00 00 00 / 7f ff 04 00
"#;

    #[test]
    fn parses_real_10_10_10_6_efibootmgr() {
        let parsed = parse_efibootmgr_v(SAMPLE_10_10_10_6).unwrap();
        assert_eq!(parsed.boot_current.as_deref(), Some("0000"));
        assert_eq!(parsed.boot_next, None);
        assert_eq!(parsed.timeout_seconds, Some(1));
        assert_eq!(parsed.boot_order, vec!["0000", "0003", "0001", "0002", "0004"]);
        assert_eq!(parsed.entries.len(), 5);

        let ubuntu = &parsed.entries[0];
        assert_eq!(ubuntu.id, "0000");
        assert_eq!(ubuntu.label, "Ubuntu");
        assert_eq!(ubuntu.os_kind, OsKind::Ubuntu);
        assert!(ubuntu.active);
        assert_eq!(
            ubuntu.partition_uuid.as_deref(),
            Some("1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb")
        );
        assert_eq!(ubuntu.efi_path.as_deref(), Some("\\EFI\\UBUNTU\\SHIMX64.EFI"));

        let win = &parsed.entries[3];
        assert_eq!(win.id, "0003");
        assert_eq!(win.label, "Windows Boot Manager");
        assert_eq!(win.os_kind, OsKind::Windows);
        assert!(win.active);
        assert_eq!(win.partition_number, Some(1));
        assert_eq!(
            win.partition_uuid.as_deref(),
            Some("e160335d-6994-4431-8561-48c7f9016b61")
        );
        assert_eq!(
            win.efi_path.as_deref(),
            Some("\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI")
        );
    }

    #[test]
    fn parses_boot_next_and_inactive_entry() {
        let input = "BootNext: 0003\nBootCurrent: 0000\nTimeout: 3 seconds\nBootOrder: 0000,0003\nBoot0000* Ubuntu\tHD(1,GPT,1c7ee5e5-e0d2-4f42-81bb-4ce3fc22aaeb,0x800,0x100000)/File(\\EFI\\UBUNTU\\SHIMX64.EFI)\nBoot0003 Windows Boot Manager\tHD(1,GPT,e160335d-6994-4431-8561-48c7f9016b61,0x800,0x32000)/File(\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI)\n";
        let parsed = parse_efibootmgr_v(input).unwrap();
        assert_eq!(parsed.boot_next.as_deref(), Some("0003"));
        assert!(!parsed.entries[1].active);
    }
}
