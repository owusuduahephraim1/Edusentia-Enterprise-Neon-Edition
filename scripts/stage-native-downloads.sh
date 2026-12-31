#!/usr/bin/env bash
# Stage verified GitHub Release binaries as same-origin Cloudflare Pages assets.
# This executes server-side in GitHub Actions. Visitors download only from edusentia.com.
set -euo pipefail

REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"
DEST="public-site/downloads"
ANDROID="Edusentia-Enterprise-Neon-Android.apk"
WINDOWS="Edusentia-Enterprise-Neon-Setup-x64.exe"
MSI="Edusentia-Enterprise-Neon-Windows-x64.msi"
PREVIOUS="Edusentia-Enterprise-Neon-Previous-Setup-x64.exe"
CHECKSUMS="SHA256SUMS.txt"
METADATA="android-update.json"
MAX_ASSET_BYTES=$((25 * 1024 * 1024))

command -v gh >/dev/null
command -v sha256sum >/dev/null
command -v jq >/dev/null
command -v od >/dev/null
test -n "${GH_TOKEN:-}" || { echo "::error::GitHub release read token is unavailable."; exit 1; }

# Never deploy a page containing first-party binary links without valid binary files.
mkdir -p "$DEST"
gh release download --repo "$REPO" --dir "$DEST" \
  --pattern "$ANDROID" --pattern "$WINDOWS" --pattern "$MSI" --pattern "$PREVIOUS" \
  --pattern "$CHECKSUMS" --pattern "$METADATA"

test -s "$DEST/$ANDROID"
test -s "$DEST/$WINDOWS"
test -s "$DEST/$MSI"
test -s "$DEST/$PREVIOUS"
test -s "$DEST/$CHECKSUMS"
test -s "$DEST/$METADATA"

(
  cd "$DEST"
  sha256sum --check "$CHECKSUMS"
)

# Do not serve stale, substituted or unrelated update metadata. Compare it to
# the exact APK that has just been verified against the published SHA-256 list.
apk_sha=$(sha256sum "$DEST/$ANDROID" | cut -d ' ' -f1)
apk_bytes=$(stat -c %s "$DEST/$ANDROID")
jq -e --arg sha "$apk_sha" --argjson bytes "$apk_bytes" \
  '.schemaVersion == 1
    and .packageName == "app.edusentia.enterprise.neon"
    and .apkUrl == "https://edusentia.com/downloads/Edusentia-Enterprise-Neon-Android.apk"
    and .versionCode > 0 and (.versionName | type == "string" and length > 0)
    and .sha256 == $sha and .sizeBytes == $bytes' "$DEST/$METADATA" >/dev/null

for asset in "$DEST/$ANDROID" "$DEST/$WINDOWS" "$DEST/$MSI" "$DEST/$PREVIOUS"; do
  bytes=$(wc -c < "$asset")
  if [ "$bytes" -lt 100000 ] || [ "$bytes" -gt "$MAX_ASSET_BYTES" ]; then
    echo "::error::Installer size is outside safe Pages static-asset bounds: $asset ($bytes bytes)."
    exit 1
  fi
done

# Reject unexpected assets even if their extension and checksum file match.
android_magic=$(od -An -tx1 -N2 "$DEST/$ANDROID" | tr -d ' \n')
windows_magic=$(od -An -tx1 -N2 "$DEST/$WINDOWS" | tr -d ' \n')
msi_magic=$(od -An -tx1 -N8 "$DEST/$MSI" | tr -d ' \n')
legacy_magic=$(od -An -tx1 -N2 "$DEST/$PREVIOUS" | tr -d ' \n')
test "$android_magic" = "504b" || { echo "::error::Android asset is not an APK/ZIP."; exit 1; }
test "$windows_magic" = "4d5a" || { echo "::error::Windows asset is not a PE executable."; exit 1; }
test "$msi_magic" = "d0cf11e0a1b11ae1" || { echo "::error::Windows MSI is not an OLE installer file."; exit 1; }
test "$legacy_magic" = "4d5a" || { echo "::error::Legacy Windows EXE is not a PE executable."; exit 1; }
# Grandfather only the exact published 7.6.0 pair. Any replacement must be
# the same pair verified by the Authenticode and Tauri checks for this deployment.
exe_sha=$(sha256sum "$DEST/$WINDOWS" | cut -d ' ' -f1)
msi_sha=$(sha256sum "$DEST/$MSI" | cut -d ' ' -f1)
if [[ "$exe_sha" != 9e06b93f91fef50f07a6639cb848d588478335bc7f8c2c90b9f01420fa1719ff ||
      "$msi_sha" != 4924c23332189da704a99586b5439762ec9e5446c88399418ba5dfbb8e45b5fa ]]; then
  jq -e --arg exe "$exe_sha" --arg msi "$msi_sha" \
    'length > 0 and .[-1].sha256 == $exe and .[-1].msi_sha256 == $msi' scripts/windows-releases.json >/dev/null ||
    { echo "::error::Installer pair lacks approved release pins."; exit 1; }
fi

# Preserve the prior user-accepted v7.5.14 browser-backed recovery build exactly.
previous_sha=$(sha256sum "$DEST/$PREVIOUS" | cut -d ' ' -f1)
test "$previous_sha" = "1e07ed4484846addc16a050cbc3d857a6520d7db69d780ee137801fc49fc1dcf" || {
  echo "::error::Legacy Windows recovery installer has changed."; exit 1;
}

echo "Verified current Android, native EXE+MSI and unchanged legacy Windows installer as first-party static downloads."
