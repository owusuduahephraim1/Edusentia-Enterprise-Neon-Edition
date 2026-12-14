#!/usr/bin/env python3
"""Manual, privacy-safe Nipe A4 visual acceptance (not a public CI asset).

Usage (authorized local workstation only):
  python scripts/verify_private_a4_footer.py \
      --reference "/private/Nipe Terminal Report Card Tamplate for all Basic.pdf" \
      --candidate "/private/generated-synthetic-or-authorized-report.pdf"

Requires: pip install pymupdf pillow numpy scikit-image
Does not write or transmit the supplied PDF, learner text, or visual pixels.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import sys
from pathlib import Path
import fitz
import numpy as np
from PIL import Image
from skimage.metrics import structural_similarity as ssim

OWNER_SHA = "ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec"
A4 = (595.56, 842.04)

def one_page(path: Path):
    doc = fitz.open(path)
    try:
        if len(doc) != 1:
            raise ValueError("The compared report must be exactly one A4 page.")
        page = doc[0]
        if (abs(page.rect.width-A4[0]) > .4 or
                abs(page.rect.height-A4[1]) > .4):
            raise ValueError("Page geometry changed from the authorized A4 reference.")
        pix = page.get_pixmap(matrix=fitz.Matrix(3.15,3.15),alpha=False)
        return Image.frombytes("RGB",(pix.width,pix.height),pix.samples)
    finally:
        doc.close()

def main():
    parser=argparse.ArgumentParser(description="Owner-local reference footer visual gate")
    parser.add_argument("--reference",required=True,type=Path)
    parser.add_argument("--candidate",required=True,type=Path)
    parser.add_argument("--minimum-ssim",type=float,default=.98)
    args=parser.parse_args()
    digest=hashlib.sha256(args.reference.read_bytes()).hexdigest()
    if digest != OWNER_SHA:
        raise ValueError("The selected owner PDF is not the approved SHA-256 reference.")
    original=one_page(args.reference)
    rendered=one_page(args.candidate)
    if original.size!=rendered.size:
        raise ValueError("PDF raster dimensions differ despite A4 page-size check.")
    # These bounds contain ONLY the generic grading panel and report integrity
    # footer. No names, scores, signature or QR are read into the comparison.
    y=round(625*3.15)
    ref=np.asarray(original.crop((0,y,original.width,original.height)).convert("L"))
    act=np.asarray(rendered.crop((0,y,rendered.width,rendered.height)).convert("L"))
    score=float(ssim(ref,act,data_range=255))
    passed=score>=args.minimum_ssim
    print(json.dumps({
        "reference_sha256":digest,
        "page":"A4 portrait",
        "region":"generic lower guide, y=625..842.04pt only",
        "grayscale_ssim":round(score,6),
        "minimum_required":args.minimum_ssim,
        "passed":passed
    },indent=2))
    return 0 if passed else 1

if __name__=="__main__":
    try: sys.exit(main())
    except Exception as exc:
        print(json.dumps({"passed":False,"error":str(exc)}),file=sys.stderr)
        sys.exit(2)
