use crate::model::{OsBootError, Result};

pub const LOAD_OPTION_ACTIVE: u32 = 0x0000_0001;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedLoadOption {
    pub attributes: u32,
    pub active: bool,
    pub description: String,
    pub partition_number: Option<u32>,
    pub partition_uuid: Option<String>,
    pub efi_path: Option<String>,
    pub device_path_summary: Option<String>,
}

/// Strip the 4-byte attribute header prepended by Linux efivarfs (`/sys/firmware/efi/efivars/*`).
pub fn strip_efivarfs_header(bytes: &[u8]) -> Result<&[u8]> {
    if bytes.len() < 4 {
        return Err(OsBootError::ParseError(
            "efivarfs variable shorter than 4-byte attribute header".to_string(),
        ));
    }
    Ok(&bytes[4..])
}

/// Decode a 16-byte UEFI mixed-endian GUID into lowercase hyphenated UUID string.
pub fn decode_efi_guid(bytes: &[u8]) -> Option<String> {
    if bytes.len() != 16 {
        return None;
    }
    let d1 = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
    let d2 = u16::from_le_bytes([bytes[4], bytes[5]]);
    let d3 = u16::from_le_bytes([bytes[6], bytes[7]]);
    Some(format!(
        "{:08x}-{:04x}-{:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        d1,
        d2,
        d3,
        bytes[8],
        bytes[9],
        bytes[10],
        bytes[11],
        bytes[12],
        bytes[13],
        bytes[14],
        bytes[15]
    ))
}

/// Parse a raw `EFI_LOAD_OPTION` buffer (without efivarfs 4-byte prefix).
pub fn parse_load_option(raw: &[u8]) -> Result<ParsedLoadOption> {
    if raw.len() < 8 {
        return Err(OsBootError::ParseError(format!(
            "EFI_LOAD_OPTION too short ({} bytes)",
            raw.len()
        )));
    }

    let attributes = u32::from_le_bytes([raw[0], raw[1], raw[2], raw[3]]);
    let active = (attributes & LOAD_OPTION_ACTIVE) != 0;
    let file_path_list_len = u16::from_le_bytes([raw[4], raw[5]]) as usize;

    // Null-terminated UTF-16LE Description starting at offset 6
    let mut pos = 6usize;
    let mut desc_units = Vec::new();
    let mut found_null = false;
    while pos + 1 < raw.len() {
        let unit = u16::from_le_bytes([raw[pos], raw[pos + 1]]);
        pos += 2;
        if unit == 0 {
            found_null = true;
            break;
        }
        desc_units.push(unit);
    }
    if !found_null {
        return Err(OsBootError::ParseError(
            "EFI_LOAD_OPTION description missing UTF-16LE null terminator".to_string(),
        ));
    }

    let description = String::from_utf16_lossy(&desc_units);
    let dp_end = pos.saturating_add(file_path_list_len).min(raw.len());
    let dp_bytes = &raw[pos..dp_end];

    let mut partition_number = None;
    let mut partition_uuid = None;
    let mut efi_path = None;
    let mut summary_parts = Vec::new();

    let mut dp_pos = 0usize;
    while dp_pos + 4 <= dp_bytes.len() {
        let node_type = dp_bytes[dp_pos];
        let node_subtype = dp_bytes[dp_pos + 1];
        let node_len = u16::from_le_bytes([dp_bytes[dp_pos + 2], dp_bytes[dp_pos + 3]]) as usize;

        if node_len < 4 || dp_pos + node_len > dp_bytes.len() {
            break;
        }

        let node = &dp_bytes[dp_pos..dp_pos + node_len];
        // End of Hardware Device Path (Entire Device Path)
        if node_type == 0x7F && node_subtype == 0xFF {
            break;
        }

        // Media Device Path (0x04) -> Hard Drive (0x01)
        if node_type == 0x04 && node_subtype == 0x01 && node.len() >= 42 {
            let part_num = u32::from_le_bytes([node[4], node[5], node[6], node[7]]);
            let start = u64::from_le_bytes([
                node[8], node[9], node[10], node[11], node[12], node[13], node[14], node[15],
            ]);
            let size = u64::from_le_bytes([
                node[16], node[17], node[18], node[19], node[20], node[21], node[22], node[23],
            ]);
            let sig_type = node[41];
            partition_number = Some(part_num);
            if sig_type == 0x02 {
                if let Some(guid) = decode_efi_guid(&node[24..40]) {
                    summary_parts.push(format!(
                        "HD({},GPT,{},{:#x},{:#x})",
                        part_num, guid, start, size
                    ));
                    partition_uuid = Some(guid);
                }
            } else {
                summary_parts.push(format!("HD({},MBR,{:#x},{:#x})", part_num, start, size));
            }
        }
        // Media Device Path (0x04) -> File Path (0x04)
        else if node_type == 0x04 && node_subtype == 0x04 && node.len() > 4 {
            let path_bytes = &node[4..];
            let mut units = Vec::with_capacity(path_bytes.len() / 2);
            for chunk in path_bytes.as_chunks::<2>().0 {
                let u = u16::from_le_bytes([chunk[0], chunk[1]]);
                if u == 0 {
                    break;
                }
                units.push(u);
            }
            let path_str = String::from_utf16_lossy(&units);
            if !path_str.is_empty() {
                summary_parts.push(format!("File({})", path_str));
                efi_path = Some(path_str);
            }
        }
        // BIOS Boot Specification Device Path (0x05, 0x01)
        else if node_type == 0x05 && node_subtype == 0x01 && node.len() >= 8 {
            let dev_type = u16::from_le_bytes([node[4], node[5]]);
            summary_parts.push(format!("BBS({},0x0)", dev_type));
        }

        dp_pos += node_len;
    }

    let device_path_summary = if summary_parts.is_empty() {
        None
    } else {
        Some(summary_parts.join("/"))
    };

    Ok(ParsedLoadOption {
        attributes,
        active,
        description,
        partition_number,
        partition_uuid,
        efi_path,
        device_path_summary,
    })
}

/// Toggle `LOAD_OPTION_ACTIVE` in an `EFI_LOAD_OPTION` buffer and return modified bytes.
pub fn set_load_option_active(raw: &[u8], active: bool) -> Result<Vec<u8>> {
    if raw.len() < 4 {
        return Err(OsBootError::ParseError(
            "EFI_LOAD_OPTION too short to update attributes".to_string(),
        ));
    }
    let mut out = raw.to_vec();
    let mut attrs = u32::from_le_bytes([out[0], out[1], out[2], out[3]]);
    if active {
        attrs |= LOAD_OPTION_ACTIVE;
    } else {
        attrs &= !LOAD_OPTION_ACTIVE;
    }
    out[0..4].copy_from_slice(&attrs.to_le_bytes());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn build_sample_load_option(active: bool, desc: &str, guid_bytes: [u8; 16], file_path: &str) -> Vec<u8> {
        let mut dp = Vec::new();
        // HD GPT node (42 bytes)
        dp.push(0x04);
        dp.push(0x01);
        dp.extend_from_slice(&42u16.to_le_bytes());
        dp.extend_from_slice(&1u32.to_le_bytes()); // part 1
        dp.extend_from_slice(&0x800u64.to_le_bytes());
        dp.extend_from_slice(&0x32000u64.to_le_bytes());
        dp.extend_from_slice(&guid_bytes);
        dp.push(0x02); // GPT
        dp.push(0x02); // GUID signature

        // File path node
        let mut path_utf16: Vec<u8> = file_path
            .encode_utf16()
            .chain(std::iter::once(0))
            .flat_map(|u| u.to_le_bytes())
            .collect();
        let fp_len = (4 + path_utf16.len()) as u16;
        dp.push(0x04);
        dp.push(0x04);
        dp.extend_from_slice(&fp_len.to_le_bytes());
        dp.append(&mut path_utf16);

        // End node
        dp.extend_from_slice(&[0x7F, 0xFF, 0x04, 0x00]);

        let mut buf = Vec::new();
        let attrs: u32 = if active { LOAD_OPTION_ACTIVE } else { 0 };
        buf.extend_from_slice(&attrs.to_le_bytes());
        buf.extend_from_slice(&(dp.len() as u16).to_le_bytes());
        for u in desc.encode_utf16().chain(std::iter::once(0)) {
            buf.extend_from_slice(&u.to_le_bytes());
        }
        buf.extend_from_slice(&dp);
        buf
    }

    #[test]
    fn parses_real_rog_win_guid_and_path() {
        // Real Boot0003 bytes from 10.10.10.6 -> e160335d-6994-4431-8561-48c7f9016b61
        let guid_bytes: [u8; 16] = [
            0x5d, 0x33, 0x60, 0xe1, 0x94, 0x69, 0x31, 0x44, 0x85, 0x61, 0x48, 0xc7, 0xf9, 0x01, 0x6b, 0x61,
        ];
        let raw = build_sample_load_option(
            true,
            "Windows Boot Manager",
            guid_bytes,
            "\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI",
        );

        let parsed = parse_load_option(&raw).unwrap();
        assert!(parsed.active);
        assert_eq!(parsed.description, "Windows Boot Manager");
        assert_eq!(parsed.partition_number, Some(1));
        assert_eq!(
            parsed.partition_uuid.as_deref(),
            Some("e160335d-6994-4431-8561-48c7f9016b61")
        );
        assert_eq!(
            parsed.efi_path.as_deref(),
            Some("\\EFI\\MICROSOFT\\BOOT\\BOOTMGFW.EFI")
        );
    }

    #[test]
    fn toggles_active_flag_and_strips_efivarfs_header() {
        let guid_bytes = [1u8; 16];
        let raw = build_sample_load_option(true, "Ubuntu", guid_bytes, "\\EFI\\UBUNTU\\SHIMX64.EFI");
        let disabled = set_load_option_active(&raw, false).unwrap();
        assert!(!parse_load_option(&disabled).unwrap().active);
        let reenabled = set_load_option_active(&disabled, true).unwrap();
        assert!(parse_load_option(&reenabled).unwrap().active);

        let mut with_hdr = vec![0x07, 0x00, 0x00, 0x00];
        with_hdr.extend_from_slice(&raw);
        let stripped = strip_efivarfs_header(&with_hdr).unwrap();
        assert_eq!(stripped, raw.as_slice());
    }
}
