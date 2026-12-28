#!/usr/bin/env bash
# Fetch the classic Winamp 2.91 base skin from the Webamp project.
# It isn't ours, so it isn't in this repo. ArchAmp recolours it on your machine.
set -euo pipefail
cd "$(dirname "$0")/.."

url="https://raw.githubusercontent.com/captbaritone/webamp/master/packages/webamp/assets/skins/base-2.91.wsz"
sum="cb2e5361a5208878855ae2c6c4a842df6cb71590b2c4405fe8776258c82e59bb"
out="public/skins/base-2.91.wsz"

if echo "$sum  $out" | sha256sum --check --status 2>/dev/null; then
  exit 0
fi
mkdir -p public/skins
curl -fsSL "$url" -o "$out.part"
if ! echo "$sum  $out.part" | sha256sum --check --status; then
  rm -f "$out.part"
  echo "The base skin that was downloaded isn't the one expected, so it was thrown away." >&2
  exit 1
fi
mv "$out.part" "$out"
