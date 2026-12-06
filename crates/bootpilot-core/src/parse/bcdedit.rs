use crate::model::{OsBootError, Result};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BcdFirmwareEntry {
    pub identifier: String,
    pub description: Option<String>,
    pub device: Option<String>,
    pub path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BcdFirmwareParsed {
    pub display_order: Vec<String>,
    pub boot_sequence: Vec<String>,
    pub timeout_seconds: Option<u16>,
    pub entries: Vec<BcdFirmwareEntry>,
}

/// Parse English or Simplified Chinese `bcdedit /enum firmware` output.
pub fn parse_bcdedit_firmware(output: &str) -> Result<BcdFirmwareParsed> {
    let mut display_order = Vec::new();
    let mut boot_sequence = Vec::new();
    let mut timeout_seconds = None;
    let mut entries = Vec::new();

    #[derive(Copy, Clone, PartialEq, Eq)]
    enum ListField {
        DisplayOrder,
        BootSequence,
    }

    let mut current_id: Option<String> = None;
    let mut current_desc: Option<String> = None;
    let mut current_dev: Option<String> = None;
    let mut current_path: Option<String> = None;
    let mut in_fwbootmgr = false;
    let mut active_list: Option<ListField> = None;

    let flush_entry = |id: &mut Option<String>,
                       desc: &mut Option<String>,
                       dev: &mut Option<String>,
                       path: &mut Option<String>,
                       in_fw: bool,
                       entries: &mut Vec<BcdFirmwareEntry>| {
        if let Some(identifier) = id.take() {
            if !in_fw {
                entries.push(BcdFirmwareEntry {
                    identifier,
                    description: desc.take(),
                    device: dev.take(),
                    path: path.take(),
                });
            } else {
                desc.take();
                dev.take();
                path.take();
            }
        }
    };

    for raw_line in output.lines() {
        let line = raw_line.trim_end();
        let trimmed = line.trim();

        if trimmed.is_empty() {
            flush_entry(
                &mut current_id,
                &mut current_desc,
                &mut current_dev,
                &mut current_path,
                in_fwbootmgr,
                &mut entries,
            );
            in_fwbootmgr = false;
            active_list = None;
            continue;
        }

        // Section separator lines like "-----" or section headers without key/value
        if trimmed.chars().all(|c| c == '-') {
            continue;
        }

        // Continuation line inside displayorder/bootsequence (e.g. "                        {bootmgr}")
        if let Some(list_kind) = active_list {
            if raw_line.starts_with(' ') || raw_line.starts_with('\t') {
                if let Some(tok) = extract_guid_token(trimmed) {
                    match list_kind {
                        ListField::DisplayOrder => display_order.push(tok),
                        ListField::BootSequence => boot_sequence.push(tok),
                    }
                    continue;
                }
            }
            active_list = None;
        }

        if let Some((key, val)) = split_kv(trimmed) {
            let k = key.to_ascii_lowercase();
            match k.as_str() {
                "identifier" | "标识符" => {
                    flush_entry(
                        &mut current_id,
                        &mut current_desc,
                        &mut current_dev,
                        &mut current_path,
                        in_fwbootmgr,
                        &mut entries,
                    );
                    in_fwbootmgr = val.eq_ignore_ascii_case("{fwbootmgr}");
                    current_id = Some(val.to_string());
                }
                "description" | "描述" => {
                    current_desc = Some(val.to_string());
                }
                "device" | "设备" => {
                    current_dev = Some(val.to_string());
                }
                "path" | "路径" => {
                    current_path = Some(val.to_string());
                }
                "displayorder" | "显示顺序" => {
                    if let Some(tok) = extract_guid_token(val) {
                        display_order.push(tok);
                    }
                    active_list = Some(ListField::DisplayOrder);
                }
                "bootsequence" | "启动顺序" => {
                    if let Some(tok) = extract_guid_token(val) {
                        boot_sequence.push(tok);
                    }
                    active_list = Some(ListField::BootSequence);
                }
                "timeout" | "超时" => {
                    if let Ok(secs) = val.trim().parse::<u16>() {
                        timeout_seconds = Some(secs);
                    }
                }
                _ => {}
            }
        }
    }

    flush_entry(
        &mut current_id,
        &mut current_desc,
        &mut current_dev,
        &mut current_path,
        in_fwbootmgr,
        &mut entries,
    );

    if display_order.is_empty() && entries.is_empty() {
        return Err(OsBootError::ParseError(
            "Output did not contain recognizable bcdedit firmware fields".to_string(),
        ));
    }

    Ok(BcdFirmwareParsed {
        display_order,
        boot_sequence,
        timeout_seconds,
        entries,
    })
}

fn split_kv(line: &str) -> Option<(&str, &str)> {
    // bcdedit aligns columns with multiple spaces or tabs
    let idx = line.find([' ', '\t'])?;
    let key = line[..idx].trim();
    let val = line[idx..].trim();
    if key.is_empty() || val.is_empty() {
        None
    } else {
        Some((key, val))
    }
}

fn extract_guid_token(s: &str) -> Option<String> {
    let start = s.find('{')?;
    let end = s[start..].find('}')?;
    Some(s[start..=start + end].to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_EN: &str = r#"
Firmware Boot Manager
---------------------
identifier              {fwbootmgr}
displayorder            {11111111-1111-1111-1111-111111111111}
                        {bootmgr}
bootsequence            {bootmgr}
timeout                 1

Windows Boot Manager
--------------------
identifier              {bootmgr}
device                  partition=\Device\HarddiskVolume1
path                    \EFI\Microsoft\Boot\bootmgfw.efi
description             Windows Boot Manager

Firmware Application (101fffff)
-------------------------------
identifier              {11111111-1111-1111-1111-111111111111}
device                  partition=\Device\HarddiskVolume5
path                    \EFI\ubuntu\shimx64.efi
description             Ubuntu
"#;

    const SAMPLE_ZH: &str = r#"
固件启动管理器
---------------------
标识符                  {fwbootmgr}
显示顺序                {11111111-1111-1111-1111-111111111111}
                        {bootmgr}
启动顺序                {11111111-1111-1111-1111-111111111111}
超时                    2

Windows 启动管理器
--------------------
标识符                  {bootmgr}
设备                    partition=\Device\HarddiskVolume1
path                    \EFI\Microsoft\Boot\bootmgfw.efi
描述                    Windows Boot Manager

固件应用程序 (101fffff)
-------------------------------
标识符                  {11111111-1111-1111-1111-111111111111}
设备                    partition=\Device\HarddiskVolume5
路径                    \EFI\ubuntu\shimx64.efi
描述                    Ubuntu
"#;

    #[test]
    fn parses_english_bcdedit() {
        let parsed = parse_bcdedit_firmware(SAMPLE_EN).unwrap();
        assert_eq!(
            parsed.display_order,
            vec!["{11111111-1111-1111-1111-111111111111}", "{bootmgr}"]
        );
        assert_eq!(parsed.boot_sequence, vec!["{bootmgr}"]);
        assert_eq!(parsed.timeout_seconds, Some(1));
        assert_eq!(parsed.entries.len(), 2);
        assert_eq!(parsed.entries[0].identifier, "{bootmgr}");
        assert_eq!(parsed.entries[1].description.as_deref(), Some("Ubuntu"));
    }

    #[test]
    fn parses_chinese_bcdedit() {
        let parsed = parse_bcdedit_firmware(SAMPLE_ZH).unwrap();
        assert_eq!(
            parsed.display_order,
            vec!["{11111111-1111-1111-1111-111111111111}", "{bootmgr}"]
        );
        assert_eq!(
            parsed.boot_sequence,
            vec!["{11111111-1111-1111-1111-111111111111}"]
        );
        assert_eq!(parsed.timeout_seconds, Some(2));
        assert_eq!(parsed.entries.len(), 2);
        assert_eq!(
            parsed.entries[1].path.as_deref(),
            Some("\\EFI\\ubuntu\\shimx64.efi")
        );
    }
}
