#!/usr/bin/env bash
set -euo pipefail
command -v python >/dev/null || { echo "::error::Python is required for slideshow image processing"; exit 1; }
python -c 'from PIL import Image; print("Pillow image pipeline ready:",Image.__version__)'
mkdir -p public-site/assets
# Existing Edusentia assets are the dependable fallback if a free photo source is offline.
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
# Licensed Pexels photography, fetched at build-time only. These are free
# high-resolution source photos, locally optimized and hosted by Cloudflare Pages.
# Pexels License: https://www.pexels.com/license/
# Reference pages: /photo/5212336, /photo/7742816, /photo/5415450,
# /photo/6694547, and /photo/8112202.
urls=(
 "https://images.pexels.com/photos/5212336/pexels-photo-5212336.jpeg?auto=compress&cs=tinysrgb&w=2560"
 "https://images.pexels.com/photos/7742816/pexels-photo-7742816.jpeg?auto=compress&cs=tinysrgb&w=2560"
 "https://images.pexels.com/photos/5415450/pexels-photo-5415450.jpeg?auto=compress&cs=tinysrgb&w=2560"
 "https://images.pexels.com/photos/6694547/pexels-photo-6694547.jpeg?auto=compress&cs=tinysrgb&w=2560"
 "https://images.pexels.com/photos/8112202/pexels-photo-8112202.jpeg?auto=compress&cs=tinysrgb&w=2560"
)
for i in "${!names[@]}"; do
  source="${local_sources[$i]}"
  target="public-site/assets/${names[$i]}"
  [[ -s "$source" ]] || { echo "::error::Missing image source: $source"; exit 1; }
  remote="/tmp/edusentia-image-${i}"
  if curl --fail --location --silent --show-error --max-time 25 --retry 1 "${urls[$i]}" -o "$remote" \
      && [[ "$(wc -c < "$remote")" -ge 90000 ]] \
      && python -c 'from PIL import Image; import sys; im=Image.open(sys.argv[1]); im.verify()' "$remote"; then
    source="$remote"
    echo "Using full-detail licensed photo for slide ${names[$i]}"
  else
    echo "::warning::Photo source unavailable; using the existing Edusentia image for ${names[$i]}"
  fi
  python - "$source" "$target" <<'PY'
from PIL import Image, ImageOps, ImageEnhance, ImageFilter
import sys, os
source, target = sys.argv[1:]
with Image.open(source) as image:
    image = ImageOps.exif_transpose(image).convert("RGB")
    image = ImageOps.fit(image, (2560, 1440), method=Image.Resampling.LANCZOS, centering=(0.56,0.5))
    image = ImageEnhance.Color(image).enhance(1.035)
    image = image.filter(ImageFilter.UnsharpMask(radius=1.0, percent=100, threshold=3))
    image.save(target, "WEBP", quality=85, method=6)
with Image.open(target) as check:
    assert check.size == (2560,1440), (target,check.size)
bytes_ = os.path.getsize(target)
assert 20000 < bytes_ < 2100000, (target,bytes_)
print(f"Generated {target} (2560x1440, {bytes_:,} bytes)")
PY
done
