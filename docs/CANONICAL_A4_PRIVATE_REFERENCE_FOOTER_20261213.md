# Nipe A4 report card: protected exact-reference footer

## Why this is necessary

The original owner-uploaded single-page A4 template differs materially from
the previous programmatic reconstruction in the grading table, the five
illustrated interpretation tips, and the legal footer. The official owner
reference SHA-256 is:

`ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec`.

The original contains **example learner data and a sample signature and QR**.
It must **never be included in GitHub, exposed in another tenant's report, or
used as a public image asset**.

## New report output behavior

1. All Basic 1–9 report cards still pass through the same authorized report
   preview and PDF output flow, using the current school, learner, SBA results,
   approved subjects, grade and publication state.
2. A Nipe Basic 1–6 report additionally loads the uploaded `basic_1_6`
   reference from the **existing private tenant R2 object path** through
   `api.downloadFile` and the certified template-listing RPC.
3. Before drawing any source artwork, the application verifies **SHA-256**,
   the one-page A4 geometry and neutral grade-guide text anchors. If it does
   not match, the PDF fails visibly with a School Settings correction instead
   of substituting an unrelated template.
4. **Only the verified source header (x=18.6–576.8, y=13.6–109.3) and the generic source region y=625–842.04 PDF points** are cropped
   into a canvas. All student names, admission numbers, marks, sample Principal signature and demo QR are in the **excluded interior y=109.3–625** and are never reused. The Nipe logo and school heading are copied only for Nipe's own authenticated reports. Dynamic fields are generated as before.
5. When a report-scoped custom grading policy is present, its dynamic guide
   takes precedence over the source's default nine-band grading legend. A
   school's actual grades and remarks must never be manipulated to mimic
   another school's grading policy.
6. Other tenants retain a clean A4 layout using their own branding and
   approved school grade labels. This Nipe-specific private reference path
   is **not** a way to copy Nipe's logo or private PDF to other tenants.

## Evidence and repeatable acceptance

- Source-only synthetic Node checks verify the SHA pin, private-R2 gate,
  footer source crop and exclusion of the populated upper region.
- GitHub Chromium tests continue to check tenant neutrality, zero-placeholder
  photo behavior, colored remarks, publication safeguards, and 11+ subjects.
- `scripts/verify_private_a4_footer.py` is an **owner-local** tool that reads
  the supplied private sample and an approved generated PDF without copying,
  logging or uploading personal contents. Required static-panel SSIM is **0.98**.
- In a local offline proof, an A4 synthetic report with the verified PDF's
  approved safe school header plus generic lower image composited into the appropriate crop reached
  **0.99915 grayscale SSIM** for that region. This is a **method verification**,
  not yet an authenticated live school report or owner acceptance.
- A real protected Nipe Basic 3 report must be tested against the uploaded
  source after the approved template is assigned and commercial checks pass.

## Protected release

Keep **PR #301 DRAFT**. No live migration, school record, registered report
PDF, Windows/Android installer, payment, license or protected R2 object is
modified by this implementation. The separate existing frozen commercial
baseline failure must be resolved through its proper owner-approved
attestation, never bypassed.
