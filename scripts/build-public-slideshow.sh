#!/usr/bin/env bash
set -euo pipefail
command -v ffmpeg >/dev/null || { echo "::error::FFmpeg is required to produce optimized slideshow images"; exit 1; }
command -v ffprobe >/dev/null || { echo "::error::FFprobe is required for slide metadata validation"; exit 1; }
mkdir -p public-site/assets
# Five distinct Edusentia-owned image sources from the public website repository.
# 2560x1440 WebP assets are generated once during deployment and hosted by
# Cloudflare Pages. No external image CDN, hotlinking, or short-lived share URLs.
sources=(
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
for i in "${!names[@]}"; do
  source="${sources[$i]}"
  target="public-site/assets/${names[$i]}"
  [[ -s "$source" ]] || { echo "::error::Missing image source: $source"; exit 1; }
  ffmpeg -hide_banner -loglevel error -y -i "$source" \
    -vf "scale=2560:1440:force_original_aspect_ratio=increase:flags=lanczos,crop=2560:1440,unsharp=3:3:0.26,format=yuv420p" \
    -frames:v 1 -c:v libwebp -quality 87 -compression_level 5 "$target"
  dimensions="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$target")"
  [[ "$dimensions" == "2560x1440" ]] || { echo "::error::Bad slide resolution: $target ($dimensions)"; exit 1; }
  bytes="$(wc -c < "$target")"
  [[ "$bytes" -gt 20000 && "$bytes" -lt 2100000 ]] || { echo "::error::Unexpected slide size $bytes: $target"; exit 1; }
  echo "Generated $target, $dimensions, $bytes bytes"
done
