#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

echo "==> Checking Ubuntu build dependencies..."
for pkg in libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev efibootmgr; do
  if ! dpkg -s "$pkg" >/dev/null 2>&1; then
    echo "Missing package: $pkg"
    echo "Install prerequisites with:"
    echo "  sudo apt-get update && sudo apt-get install -y build-essential pkg-config libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev efibootmgr"
    exit 1
  fi
done

echo "==> Building frontend..."
npm --prefix ui ci
npm --prefix ui run build

echo "==> Building bootpilot CLI (release)..."
cargo build --release -p bootpilot-cli
mkdir -p src-tauri/binaries
TARGET_TRIPLE="$(rustc -vV | awk '/host:/ { print $2 }')"
cp target/release/bootpilot "src-tauri/binaries/bootpilot-${TARGET_TRIPLE}"
chmod +x "src-tauri/binaries/bootpilot-${TARGET_TRIPLE}"

echo "==> Building BootPilot desktop app (Tauri bundle)..."
if command -v cargo-tauri >/dev/null 2>&1 || cargo tauri --version >/dev/null 2>&1; then
  cargo tauri build --config src-tauri/tauri.bundle.conf.json
else
  cargo build --release -p bootpilot-app
  echo "Note: install tauri-cli ('cargo install tauri-cli --version ^2') to generate .deb / .AppImage bundles."
fi

echo "==> Build complete:"
echo "  CLI: ${ROOT_DIR}/target/release/bootpilot"
echo "  GUI: ${ROOT_DIR}/target/release/bootpilot-app"
