use crate::model::{
    BackupDiff, BackupPayload, BootEntry, BootState, OsBootError, OsKind, Result,
};
use chrono::Utc;
use std::collections::HashSet;

/// Validate and normalize a 4-hex-digit boot entry ID (e.g. "0003").
pub fn validate_boot_id(id: &str) -> Result<String> {
    let trimmed = id.trim();
    if trimmed.len() == 4 && trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        Ok(trimmed.to_ascii_uppercase())
    } else {
        Err(OsBootError::InvalidBootId(id.to_string()))
    }
}

/// Resolve a user target ("0003", "win", "windows", "ubuntu", "linux", or substring)
/// against the current boot entries.
pub fn resolve_target<'a>(state: &'a BootState, target: &str) -> Result<&'a BootEntry> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err(OsBootError::EntryNotFound(target.to_string()));
    }

    // 1. Exact 4-hex-digit boot ID match
    if let Ok(norm_id) = validate_boot_id(trimmed) {
        return state
            .entries
            .iter()
            .find(|e| e.id == norm_id)
            .ok_or(OsBootError::EntryNotFound(norm_id));
    }

    let lower = trimmed.to_ascii_lowercase();

    // 2. Semantic OS aliases
    let kind_matches: Vec<&BootEntry> = match lower.as_str() {
        "win" | "windows" => state
            .entries
            .iter()
            .filter(|e| e.os_kind == OsKind::Windows)
            .collect(),
        "ubuntu" => state
            .entries
            .iter()
            .filter(|e| e.os_kind == OsKind::Ubuntu)
            .collect(),
        "linux" => state
            .entries
            .iter()
            .filter(|e| matches!(e.os_kind, OsKind::Ubuntu | OsKind::Linux))
            .collect(),
        "refind" => state
            .entries
            .iter()
            .filter(|e| e.os_kind == OsKind::Refind)
            .collect(),
        _ => Vec::new(),
    };

    if kind_matches.len() == 1 {
        return Ok(kind_matches[0]);
    } else if kind_matches.len() > 1 {
        let ids = kind_matches
            .iter()
            .map(|e| format!("{} ({})", e.id, e.label))
            .collect::<Vec<_>>()
            .join(", ");
        return Err(OsBootError::AmbiguousTarget(target.to_string(), ids));
    }

    // 3. Exact case-insensitive label match
    let exact_label: Vec<&BootEntry> = state
        .entries
        .iter()
        .filter(|e| e.label.eq_ignore_ascii_case(trimmed))
        .collect();
    if exact_label.len() == 1 {
        return Ok(exact_label[0]);
    }

    // 4. Case-insensitive substring match
    let sub_matches: Vec<&BootEntry> = state
        .entries
        .iter()
        .filter(|e| e.label.to_ascii_lowercase().contains(&lower))
        .collect();
    match sub_matches.len() {
        0 => Err(OsBootError::EntryNotFound(target.to_string())),
        1 => Ok(sub_matches[0]),
        _ => {
            let ids = sub_matches
                .iter()
                .map(|e| format!("{} ({})", e.id, e.label))
                .collect::<Vec<_>>()
                .join(", ");
            Err(OsBootError::AmbiguousTarget(target.to_string(), ids))
        }
    }
}

pub fn create_backup(state: &BootState) -> BackupPayload {
    BackupPayload {
        schema_version: 1,
        created_at: Utc::now().to_rfc3339(),
        host_os: state.host_os.clone(),
        boot_order: state.boot_order.clone(),
        timeout_seconds: state.timeout_seconds,
        entries: state.entries.clone(),
    }
}

pub fn diff_backup(current: &BootState, backup: &BackupPayload) -> BackupDiff {
    let current_ids: HashSet<&str> = current.entries.iter().map(|e| e.id.as_str()).collect();
    let current_sigs: HashSet<(Option<&str>, Option<&str>, &str)> = current
        .entries
        .iter()
        .map(|e| {
            (
                e.partition_uuid.as_deref(),
                e.efi_path.as_deref(),
                e.label.as_str(),
            )
        })
        .collect();

    let mut missing_entries = Vec::new();
    let mut existing_entries = Vec::new();

    for entry in &backup.entries {
        let sig = (
            entry.partition_uuid.as_deref(),
            entry.efi_path.as_deref(),
            entry.label.as_str(),
        );
        if current_ids.contains(entry.id.as_str()) || current_sigs.contains(&sig) {
            existing_entries.push(entry.clone());
        } else {
            missing_entries.push(entry.clone());
        }
    }

    BackupDiff {
        missing_entries,
        existing_entries,
        order_changed: current.boot_order != backup.boot_order,
        current_order: current.boot_order.clone(),
        backup_order: backup.boot_order.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::HealthStatus;

    fn sample_state() -> BootState {
        BootState {
            backend_name: "test".to_string(),
            host_os: "linux".to_string(),
            is_mock: true,
            boot_current: Some("0000".to_string()),
            boot_next: None,
            boot_order: vec!["0000".to_string(), "0003".to_string()],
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
                    raw_device_path: None,
                    raw_load_option_b64: None,
                    health: HealthStatus::Healthy,
                    health_detail: None,
                },
                BootEntry {
                    id: "0003".to_string(),
                    label: "Windows Boot Manager".to_string(),
                    os_kind: OsKind::Windows,
                    active: true,
                    partition_uuid: Some("e160335d-6994-4431-8561-48c7f9016b61".to_string()),
                    partition_number: Some(1),
                    efi_path: Some("\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI".to_string()),
                    raw_device_path: None,
                    raw_load_option_b64: None,
                    health: HealthStatus::Healthy,
                    health_detail: None,
                },
            ],
        }
    }

    #[test]
    fn validates_ids_and_resolves_targets() {
        assert_eq!(validate_boot_id("000a").unwrap(), "000A");
        assert!(validate_boot_id("003").is_err());
        assert!(validate_boot_id("000G").is_err());

        let st = sample_state();
        assert_eq!(resolve_target(&st, "win").unwrap().id, "0003");
        assert_eq!(resolve_target(&st, "WINDOWS").unwrap().id, "0003");
        assert_eq!(resolve_target(&st, "ubuntu").unwrap().id, "0000");
        assert_eq!(resolve_target(&st, "0003").unwrap().id, "0003");
        assert_eq!(resolve_target(&st, "Boot Manager").unwrap().id, "0003");
        assert!(resolve_target(&st, "arch").is_err());
    }

    #[test]
    fn backup_and_diff_detects_missing_entry() {
        let st = sample_state();
        let backup = create_backup(&st);

        let mut modified = st.clone();
        modified.entries.retain(|e| e.id != "0003");
        modified.boot_order.retain(|id| id != "0003");

        let diff = diff_backup(&modified, &backup);
        assert_eq!(diff.missing_entries.len(), 1);
        assert_eq!(diff.missing_entries[0].id, "0003");
        assert!(diff.order_changed);
    }
}
