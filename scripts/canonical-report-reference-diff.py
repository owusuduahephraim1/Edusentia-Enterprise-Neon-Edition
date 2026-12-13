#!/usr/bin/env python3
"""Private, local visual acceptance check for the owner-supplied report sample.

This tool NEVER uploads or embeds the source PDF. Run it against a local private
copy of the owner's sample and a synthetic A4 PDF produced in Chromium:
  python scripts/canonical-report-reference-diff.py \
    --reference '/private/Nipe Terminal Report Card Tamplate for all Basic.pdf' \
    --candidate '/private/synthetic-academy-alpha-no-photo.pdf' \
    --output-dir /tmp/edusentia-a4-reference-review --enforce

Dependencies: pymupdf, numpy, pillow, scikit-image.
"""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import sys

import fitz
import numpy as np
from PIL import Image, ImageChops, ImageDraw
from skimage.metrics import structural_similarity

ZONES = {
    "grading_table": (18.7, 625.0, 417.8, 813.0),
    "reading_guide": (425.0, 625.0, 577.0, 806.0),
    "footer": (18.0, 813.0, 578.0, 841.0),
}
DPI = 144
TARGET = 0.98


def render_first_page(file: Path):
    with fitz.open(str(file)) as doc:
        page = doc[0]
        if len(doc) < 1 or abs(page.rect.width - 595.56) > 0.2 or abs(page.rect.height - 842.04) > 0.2:
            raise ValueError("A4_SOURCE_GEOMETRY_INVALID")
        pix = page.get_pixmap(matrix=fitz.Matrix(DPI / 72, DPI / 72), alpha=False)
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--enforce", action="store_true", help="Exit nonzero below the 98% target")
    args = parser.parse_args()
    # This analysis is intentionally local and never makes network requests.
    original = render_first_page(args.reference)
    generated = render_first_page(args.candidate)
    if original.size != generated.size:
        raise ValueError("A4_PIXEL_GEOMETRY_MISMATCH")
    out = args.output_dir
    out.mkdir(parents=True, exist_ok=True)
    scores = {}
    for key, coords in ZONES.items():
        rect = tuple(round(v * DPI / 72) for v in coords)
        base = np.asarray(original.crop(rect))
        test = np.asarray(generated.crop(rect))
        score = structural_similarity(
            base.mean(axis=2).astype(np.uint8),
            test.mean(axis=2).astype(np.uint8),
            data_range=255,
        )
        scores[key] = {
            "ssim": round(float(score), 4),
            "mae_rgb": round(float(np.abs(base.astype(np.float32) -
                                           test.astype(np.float32)).mean()), 2),
            "accepted": bool(score >= TARGET),
        }
    (out / "static_region_metrics.json").write_text(json.dumps(scores, indent=2))
    side = Image.new("RGB", (original.width * 2 + 30, original.height + 55), "#edf2f7")
    side.paste(original, (0, 55))
    side.paste(generated, (original.width + 30, 55))
    draw = ImageDraw.Draw(side)
    draw.text((10, 15), "Private owner reference", fill="#102f60")
    draw.text((original.width + 40, 15), "Synthetic candidate (no live learner records)", fill="#102f60")
    side.save(out / "side_by_side.png")
    ImageChops.difference(original, generated).save(out / "raw_pixel_difference.png")
    print(json.dumps(scores, indent=2))
    return 2 if args.enforce and any(not row["accepted"] for row in scores.values()) else 0


if __name__ == "__main__":
    sys.exit(main())
