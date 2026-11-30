#!/usr/bin/env bash
set -euo pipefail
command -v ffmpeg >/dev/null || { echo "::error::FFmpeg is required for slideshow images"; exit 1; }
command -v ffprobe >/dev/null || { echo "::error::FFprobe is required to validate images"; exit 1; }
mkdir -p public-site/assets
# Original Edusentia-owned sources are the always-available build fallback.
local_sources=(
 "frontend/assets/public-about-education.webp"
 "frontend/assets/edusentia-auth-learning.webp"
 "frontend/assets/public-support-guidance.webp"
 "frontend/assets/public-terms-trust.webp"
 "frontend/assets/public-privacy-security.webp"
)
names=(
 "hero-overview.webp"
 "hero-teacher-planning.webp"
 "hero-academic-records.webp"
 "hero-finance-communication.webp"
 "hero-trusted-verification.webp"
)
# Verified free-to-use Unsplash photographs, downloaded ONLY during deployment.
# Production pages use local Cloudflare Pages WebPs, never third-party image URLs.
# License: https://unsplash.com/license
# photo credits: David Geneugelijk; Poddar Group of Institutions;
# Gaurav Tiwari; Zulfugar Karimov; and owner of image ZlMhixzQwdQ.
urls=(
 "https://unsplash.com/photos/a-teacher-instructs-students-in-a-classroom-CXa6E3krENE/download?force=true&w=2560"
 "https://unsplash.com/photos/teacher-guiding-students-on-computer-in-classroom-ereEoYDIl20/download?force=true&w=2560"
 "https://unsplash.com/photos/students-and-teacher-in-a-computer-classroom-lKxSeXSrKlM/download?force=true&w=2560"
 "https://unsplash.com/photos/woman-working-at-a-desk-with-a-laptop-and-notebook-Ad2TAPEhliE/download?force=true&w=2560"
 "https://unsplash.com/photos/certificate-on-white-paper-ZlMhixzQwdQ/download?force=true&w=2560"
)
for i in "${!names[@]}"; do
  source="${local_sources[$i]}"
  target="public-site/assets/${names[$i]}"
  [[ -s "$source" ]] || { echo "::error::Missing source $source"; exit 1; }
  remote="/tmp/edusentia-public-photo-${i}"
  if curl --fail --location --silent --show-error --max-time 35 \
      --retry 1 --retry-delay 1 "${urls[$i]}" -o "$remote" \
      && [[ "$(wc -c < "$remote")" -ge 90000 ]] \
      && ffprobe -v error -select_streams v:0 -show_entries stream=width -of default=noprint_wrappers=1 "$remote" | grep -q '^width='; then
    source="$remote"
    echo "Using licensed high-detail photo for slide ${names[$i]}"
  else
    echo "::warning::Photo CDN unavailable or invalid; using local Edusentia image for ${names[$i]}"
  fi
  ffmpeg -hide_banner -loglevel error -y -i "$source" \
    -vf "scale=2560:1440:force_original_aspect_ratio=increase:flags=lanczos,crop=2560:1440,unsharp=3:3:0.22,format=yuv420p" \
    -frames:v 1 -c:v libwebp -quality 86 -compression_level 5 "$target"
  dimensions="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$target")"
  [[ "$dimensions" == "2560x1440" ]] || { echo "::error::Bad slide resolution $target: $dimensions"; exit 1; }
  bytes="$(wc -c < "$target")"
  [[ "$bytes" -gt 20000 && "$bytes" -lt 2100000 ]] || { echo "::error::Unexpected slide size $target: $bytes"; exit 1; }
  echo "Generated $target, $dimensions, $bytes bytes"
done
