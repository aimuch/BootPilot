#!/usr/bin/env bash
set -euo pipefail

TARGET_USER="${1:-${SUDO_USER:-${USER:-andy}}}"
SUDOERS_DST="/etc/sudoers.d/bootpilot"
LEGACY_SCRIPT="/home/${TARGET_USER}/reboot2win.sh"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run as root: sudo $0 [username]" >&2
  exit 1
fi

if ! id "$TARGET_USER" >/dev/null 2>&1; then
  echo "User '$TARGET_USER' does not exist." >&2
  exit 1
fi

TMP_FILE="$(mktemp)"
trap 'rm -f "$TMP_FILE"' EXIT

cat >"$TMP_FILE" <<EOF
# BootPilot minimal passwordless UEFI & dual-boot helper rules
${TARGET_USER} ALL=(root) NOPASSWD: /usr/bin/efibootmgr, /usr/sbin/efibootmgr, /usr/bin/systemctl reboot, /usr/bin/systemctl reboot --firmware-setup, /usr/bin/timedatectl set-local-rtc 0, /usr/bin/timedatectl set-local-rtc 1, /usr/sbin/update-grub
EOF

visudo -cf "$TMP_FILE"
install -m 0440 "$TMP_FILE" "$SUDOERS_DST"
echo "Installed minimal sudoers rule at ${SUDOERS_DST} for user '${TARGET_USER}'."

if [[ -f "$LEGACY_SCRIPT" ]] && grep -q "sudo -S" "$LEGACY_SCRIPT"; then
  if command -v bootpilot >/dev/null 2>&1; then
    cp -p "$LEGACY_SCRIPT" "${LEGACY_SCRIPT}.bak"
    cat >"$LEGACY_SCRIPT" <<'EOF'
#!/usr/bin/env bash
exec bootpilot next win --reboot
EOF
    chmod +x "$LEGACY_SCRIPT"
    chown "${TARGET_USER}:${TARGET_USER}" "$LEGACY_SCRIPT"
    echo "Migrated legacy ${LEGACY_SCRIPT} (backup saved to ${LEGACY_SCRIPT}.bak)."
  else
    echo "Note: ${LEGACY_SCRIPT} still contains a legacy sudo password; install 'bootpilot' CLI and replace it with 'bootpilot next win --reboot'."
  fi
fi
