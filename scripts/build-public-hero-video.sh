#!/usr/bin/env bash
set -euo pipefail
photo="public-site/assets/public-about-education.webp"
output="public-site/assets/edusentia-home-hero-cinematic.mp4"
if [[ $# -ge 1 ]]; then photo="$1"; fi
if [[ $# -ge 2 ]]; then output="$2"; fi
[[ -s "$photo" ]] || { echo "Public hero source image missing: $photo" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "FFmpeg required to build Edusentia hero media" >&2; exit 1; }
command -v ffprobe >/dev/null || { echo "FFprobe required for video validation" >&2; exit 1; }
mkdir -p "$(dirname "$output")"
# Cinematic, silent original eight-second 16:9 video from the approved
# education photograph. Full-bleed backdrop, HTML overlay, static fallback.
filter="scale=1440:810:force_original_aspect_ratio=increase,crop=1440:810,zoompan=z='min(1.01+on*0.00041,1.064)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=1280x720:fps=16,eq=saturation=1.06:contrast=1.045,format=yuv420p"
ffmpeg -hide_banner -loglevel error -y -loop 1 -framerate 16 -i "$photo" \
  -vf "$filter" -frames:v 128 -an -c:v libx264 -preset veryfast -crf 29 \
  -profile:v main -level 3.1 -movflags +faststart -pix_fmt yuv420p "$output"
seconds="$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$output")"
[[ "$seconds" == 8.000000 ]] || { echo "Unexpected hero video duration: $seconds" >&2; exit 1; }
dimensions="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$output")"
[[ "$dimensions" == "1280x720" ]] || { echo "Unexpected hero dimensions: $dimensions" >&2; exit 1; }
bytes="$(wc -c < "$output")"
[[ "$bytes" -ge 50000 && "$bytes" -le 3500000 ]] || { echo "Hero video is outside mobile-safe size budget: $bytes" >&2; exit 1; }
echo "Edusentia cinematic hero verified: $seconds seconds, $dimensions, $bytes bytes"
