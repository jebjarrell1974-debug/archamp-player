#!/usr/bin/env bash
# Build ArchAmp from source and install it for the current user (no sudo needed
# except to install missing system packages).
set -euo pipefail
cd "$(dirname "$0")"

need=()
for pkg in webkit2gtk-4.1 gtk3 mpv rust npm gst-plugins-good gst-plugins-bad gst-libav python-pillow; do
  pacman -Q "$pkg" &>/dev/null || need+=("$pkg")
done
if ((${#need[@]})); then
  echo "Installing build/runtime packages: ${need[*]}"
  sudo pacman -S --needed --noconfirm "${need[@]}"
fi

npm ci
npx tauri build --no-bundle

install -Dm755 src-tauri/target/release/archamp "$HOME/.local/bin/archamp"
install -Dm644 src-tauri/icons/icon.png "$HOME/.local/share/icons/hicolor/512x512/apps/archamp.png"
install -Dm644 packaging/archamp.desktop "$HOME/.local/share/applications/archamp.desktop"
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true

echo
echo "ArchAmp installed. Launch it from the app launcher (Super + Space) or run: archamp"
