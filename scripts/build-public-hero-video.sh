#!/usr/bin/env bash
set -euo pipefail
photo="public-site/assets/public-about-education.webp"
output="public-site/assets/edusentia-home-hero.mp4"
if [[ $# -ge 1 ]]; then photo="$1"; fi
if [[ $# -ge 2 ]]; then output="$2"; fi
[[ -s "$photo" ]] || { echo "Public hero source image missing: $photo" >&2; exit 1; }
command -v ffmpeg >/dev/null || { echo "ffmpeg required to build the public hero video" >&2; exit 1; }
font="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
[[ -f "$font" ]] || font="$(fc-match -f '%{file}\n' 'DejaVu Sans:style=Bold' | head -1)"
[[ -s "$font" ]] || { echo "No suitable system font for hero media" >&2; exit 1; }
mkdir -p "$(dirname "$output")"
# Approved Edusentia photo, an 8-second Ken Burns move, and four short
# branded scenes. Silent and independent of third-party video providers.
filter="scale=900:750:force_original_aspect_ratio=increase,crop=900:750,zoompan=z='min(1.01+on*0.00042,1.066)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=720x600:fps=16,eq=saturation=1.04:contrast=1.02,drawbox=x=0:y=424:w=iw:h=176:color=0x061c3f@0.82:t=fill,drawtext=fontfile=$font:text='TEACHING AND LEARNING':fontcolor=white:fontsize=27:x=34:y=470:enable='between(t,0,1.999)',drawtext=fontfile=$font:text='WEEKLY LESSON PLANNING':fontcolor=white:fontsize=25:x=34:y=470:enable='between(t,2,3.999)',drawtext=fontfile=$font:text='CONNECTED SCHOOL OPERATIONS':fontcolor=white:fontsize=24:x=34:y=470:enable='between(t,4,5.999)',drawtext=fontfile=$font:text='EDUSENTIA ENTERPRISE':fontcolor=white:fontsize=29:x=34:y=470:enable='gte(t,6)',drawtext=fontfile=$font:text='One trusted academic workspace':fontcolor=0xCDE1FF:fontsize=18:x=35:y=522,format=yuv420p"
ffmpeg -hide_banner -loglevel error -y -loop 1 -framerate 16 -i "$photo" \
  -vf "$filter" -frames:v 128 -an -c:v libx264 -preset veryfast -crf 27 \
  -profile:v main -level 3.1 -movflags +faststart -pix_fmt yuv420p "$output"
seconds="$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$output")"
[[ "$seconds" == 8.000000 ]] || { echo "Unexpected hero duration: $seconds" >&2; exit 1; }
bytes="$(wc -c < "$output")"
[[ "$bytes" -ge 50000 && "$bytes" -le 3500000 ]] || { echo "Unexpected hero video size: $bytes" >&2; exit 1; }
echo "Edusentia silent 8-second hero video built: $bytes bytes"
