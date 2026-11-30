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
# Verified free-to-use Unsplash photograph references (build-time only).
# Images deployed to Cloudflare Pages are locally hosted in 2560x1440 WebP.
# License: https://unsplash.com/license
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
