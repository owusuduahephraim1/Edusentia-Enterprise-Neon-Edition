# Nipe International School | Corrected Basic 1–6 Report Card PDF
**3 December 2026 | Source-based layout correction with protected template retrieval**

## Root cause

The report editor’s **Print / Save PDF** action previously called `printableReportHtml()` in `frontend/parity-reports.js`, a generic HTML document that did **not** inspect `list_report_card_templates`, use the assignment for `basic_1_6`, or download the PDF stored in protected Cloudflare R2. It produced a school-title/photo header, five-column total/grade/remark grid, four freeform comments boxes, and a simplified attendance summary. This layout cannot match the school’s uploaded Nipe Terminal Report Card PDF.

The user's supplied one-page A4 reference was visually reviewed. It features the blue logo-and-school header, nine named subjects and one spare row, **CLASS SCORE 50%**, **EXAMS SCORE 50%**, **TOTAL 100%**, GRADE, POSITION and REMARKS, the school watermark, average/attendance/overall-position strip, attitude/conduct/interest strip, teacher/Principal comments, next-term and promotion details, QR and principal signature, issue/report numbers, the complete nine-level grading interpretation legend, right-side reading guide, and footer disclaimer.

## Correction

`frontend/official-report-card-template.js` is a narrowly scoped, dependency-free document composer. It uses the **existing** certified `list_report_card_templates` RPC to select the assigned `basic_1_6` template, downloads its original A4 **PDF** through the authenticated `/api/files/download` endpoint, and uses the locally staged pinned PDF.js renderer to draw **that exact uploaded artwork** as a high-resolution PDF background. Real report values are drawn into the template’s measured fields; the resulting one-page A4 PDF is opened directly in the existing Print / Save PDF action. The stored template stays private inside its originating school tenant.

The official report is read again through the existing `get_report_editor` guard. Score and grading fields continue to come from saved `subject_results` and `assessment_score_entries`; no input marks are rewritten. The school already calculates the SBA (40+40+20 scaled to 50%) and the exam (scaled to 50%). The print renderer **sums already weighted component scores**, separated by exam/continuous-assessment component labels, without re-scaling them. Missing subject results remain blank instead of being invented as zero/fail.

The renderer consumes existing protected APIs for per-subject positions, overall position, canonical promotion, the authorized Principal signature and the current publication verification token. Rankings are omitted for unfinished reports. Only **approved/published** copies may display a real saved Principal signature; only **published and still-valid** copies may show a newly generated QR for `https://verify.edusentia.com/?verify=<token>&school=<code>`. The generic QR image and the sample handwritten signature baked into the uploaded file are always covered so they cannot be mistaken for authentic credentials.

## Deliberate limits and safeguards

- Nipe-specific placement is activated only for a **one-page A4 PDF** whose extracted text identifies the uploaded Nipe Basic 1–6 format. A different uploaded design is not silently forced through the same field coordinates.
- If Nipe Basic 1–6 has no assigned template or it was uploaded as DOCX, the user sees an actionable message; the system **does not silently revert** to the unrelated generic layout.
- For other school ranges with no uploaded design, the existing built-in print fallback is unchanged.
- The source Nipe template contains the spelling **“Week”** for Grade 8 although its explanation says *Weak performance*. The uploaded artwork is preserved exactly; the report value remains the certified stored grade/remark until the school revises the source design.
- The school header in this scoped Nipe design comes from its original uploaded PDF. The renderer refuses to use that artwork for another school; it cannot copy a school’s design across tenants.
- This correction does not overwrite existing registered published PDF artifacts. Those are separate audited, signed documents. To replace one, a permitted school official must use the existing **Upload official report PDF** / **register_report_pdf** workflow after review, retaining the publication checksum and revision trail.
- No Neon or Supabase schema changes, new Cloudflare services, additional billable services, grade calculations, role permissions, or uploads to GitHub of the private school PDF.

## Verification

`tests/official-report-card-template.test.mjs` covers Basic/JHS/Nursery class-range mapping, the nine Nipe rows, safe handling of excess subjects, weighted assessment split, Nipe missing-template fail-closed behavior, and official verification tokens.

`scripts/official-report-card-template-browser-smoke.mjs` creates a **synthetic** A4 PDF and invokes the genuine locally staged PDF.js in Chromium. It checks generated A4 PDFs for draft and published examples, QR/signature generation, and refusal to fall back silently when the Nipe template assignment is missing. Only synthetic identities are used in screenshots.

## Acceptance remaining

CI verifies report-template rendering from a synthetic PDF, not the current protected Nipe uploaded binary in R2. The authorized school admin should confirm the assignment under **School Settings > Uploaded Report Card Designs > Basic 1 to Basic 6**, then print a Basic 3 report in a real authenticated session. Verify line-by-line alignment, academic data, class/exam score contributions, principal approval behavior and QR verification after publication. For published reports, manually review and register regenerated PDFs through the existing authorized workflow before expecting their historical download links to show the new format.
