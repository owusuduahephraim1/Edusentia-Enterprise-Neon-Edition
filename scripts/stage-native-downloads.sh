#!/usr/bin/env bash
# Stage verified GitHub Release binaries as same-origin Cloudflare Pages assets.
# This executes server-side in GitHub Actions. Visitors download only from edusentia.com.
set -euo pipefail

REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"
DEST="public-site/downloads"
ANDROID="Edusentia-Enterprise-Neon-Android.apk"
WINDOWS="Edusentia-Enterprise-Neon-Setup-x64.exe"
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
  --pattern "$ANDROID" --pattern "$WINDOWS" --pattern "$CHECKSUMS" --pattern "$METADATA"

test -s "$DEST/$ANDROID"
test -s "$DEST/$WINDOWS"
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

for asset in "$DEST/$ANDROID" "$DEST/$WINDOWS"; do
  bytes=$(wc -c < "$asset")
  if [ "$bytes" -lt 100000 ] || [ "$bytes" -gt "$MAX_ASSET_BYTES" ]; then
    echo "::error::Installer size is outside safe Pages static-asset bounds: $asset ($bytes bytes)."
    exit 1
  fi
done

# Reject unexpected assets even if their extension and checksum file match.
android_magic=$(od -An -tx1 -N2 "$DEST/$ANDROID" | tr -d ' \n')
windows_magic=$(od -An -tx1 -N2 "$DEST/$WINDOWS" | tr -d ' \n')
test "$android_magic" = "504b" || { echo "::error::Android asset is not an APK/ZIP."; exit 1; }
test "$windows_magic" = "4d5a" || { echo "::error::Windows asset is not a PE executable."; exit 1; }

echo "Verified both official installers and staged as first-party static downloads."
