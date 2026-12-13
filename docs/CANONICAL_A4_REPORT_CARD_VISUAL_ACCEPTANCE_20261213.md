# Edusentia Canonical A4 Terminal Report Card
## Exact visual-reference implementation checklist and release acceptance contract

**Status:** Design/acceptance specification only. No application code, school data, production Worker, published report, report template object, Android installer, or payment setting changed by this document.

**Visual reference:** Owner-provided 1-page PDF, `Nipe Terminal Report Card Tamplate for all Basic.pdf`. SHA-256 `ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec`. The original binary is a private owner-supplied reference and MUST NOT be committed to GitHub or exposed across school tenants.

**Design authority:** The page artwork and layout are the visual authority. The **current protected Neon report/editor records and certified grading RPCs** remain academic and authorization authorities. The template's printed demo name, admission number, grades, QR, signature, report number, school contact values and scores are NOT report data.

### 1. Authoritative measured geometry

The reference is a **single A4 portrait page approximately 595.56 × 842.04 PDF points** (210.1 × 297.05 mm). All measurements are in PDF point coordinates from its top-left. Exact final zones must be confirmed against the supplied binary at 200–300 DPI and held in one versioned layout map.

| Region | Source geometry / contents |
|---|---|
| Main page and safe bounds | 595.56 × 842.04 pt; main design aligns at x≈18.6–576.8 pt |
| Branded header | x≈18.6, y≈13.6, w≈558.2, h≈95.7; navy `#123979`, fine warm orange top rule. School logo source image occupies x≈28.0–94.3, y≈28.9–95.1 |
| School heading and subheading | Centered white serif title, mission/motto, address, contact and `Student Terminal Report`; heading approximately y22–43, report title y87–103 |
| Student identity | Name and admission number at y≈116–132; class, academic year and term on the next aligned line, roughly y≈140–156 |
| Seven-column academic grid | x≈18.6–576.8; starts around y≈161; header at y≈163–187; subject text starts around y≈192; 9 sample named rows plus a spare row, ending around y≈427 |
| Score grid columns | SUBJECT, CLASS SCORE 50%, EXAMS SCORE 50%, TOTAL 100%, GRADE, POSITION, REMARKS; preserve original column alignment, strokes and header fills |
| Watermark | Low-opacity school-specific emblem centered behind score grid; never substitute another tenant's logo |
| Summary band | Pale blue `#edf4fa` approximately y≈427–479; first line Average, Attendance, Overall Position; second line Attitude, Conduct, Interest |
| Comments and decisions | Class Teacher's Comment, Principal's Comment, Promoted To, Next Term Reopens, signature block and verification panel; approximately y≈479–625 |
| QR | Reference graphic occupies x≈488.5–546.1, y≈483.2–540.8; replace the SAMPLE QR with genuine authorized QR only on an eligible published report |
| Signature | Reference demonstration image x≈258.6–336.1, y≈549.6–594.8; strip demo and use only the school's authorized signature according to publication policy |
| Report number and issuance | Near y≈610–622; report number on left and issue date on right |
| Grading interpretation | Navy title band at x≈18.7–417.8 and y≈625–646, full 9-grade table to ≈813; right-side white/blue-outlined `HOW TO READ YOUR REPORT` panel |
| Footer | `Any Alteration, Cancellation or Erasing of any part of this report renders it void`, italic bold centered at y≈815–827, with blue/orange lower rules |

**Current implementation warning:** `frontend/official-report-card-template.js` has some overlay coordinates targeting a different prior geometry: for example, average is composed at y≈373 while the supplied reference places the average label near y≈430; first comment is composed at y≈438 while the source label starts near y≈480. **Do not assume its existing field coordinates match this newly supplied PDF.** Calibrate every position against the hash-pinned owner reference and verify with image comparisons.

### 2. Certified colors and typography

| Report element | Hex (sample reference) |
|---|---|
| Main header navy | `#123979` (major header fill) |
| Navy grading strip | `#123D79` |
| Text / blue-black | Approximately `#16223A` |
| Blue class and exam scores | `#0070C0` |
| Red total and position | `#EE0000` |
| Grade 1, Excellent | `#2CAF4A` |
| Grade 2, Very Good | `#82C341` |
| Grade 3, Good | `#217AC4` |
| Grade 4, High Average | `#7652A8` |
| Grade 5, Average | `#F39C12` |
| Grade 6, Low Average | `#FFAE00` |
| Grade 7, Pass | `#F06720` |
| Grade 8, Weak | `#E33935` |
| Grade 9, Needs improvement | `#C7001B` |
| Pale blue summary / table fills | Reference shades near `#edf4fa` and `#dce8f6` |

Use a legally distributable installed/embedded serif font with Times New Roman-compatible metrics. Do not redistribute OS font files. Verify title, table labels, body, small print and footnote sizes against actual source bounds. Preserve print backgrounds and icons. Grade/remark/interpretation colors must be computed from **the actual saved grade/remark category**, not guessed from score-string color or inferred from red/orange wording. Never change the student's recorded grade to achieve a visual color.

The sample's Grade 8 interpretation cell contains the spelling **“Week”**; the expected academic label is **“Weak.”** Treat this as a source typo: correct it in a clean reusable master only with school-owner design sign-off; do not change grading data or silently alter the protected Nipe binary. All other wording should follow the approved school reference.

### 3. Source-safe master and tenant isolation

- [ ] Derive a **clean, unfilled A4 master** at the exact visual geometry. Strip example student names, admission IDs, academic dates, example marks, sample class rank, placeholder verification QR, sample signature, sample report number and issuance. Do not create live outputs by placing text over unremoved example data.
- [ ] Keep **Nipe's original uploaded PDF private** in its existing tenant-bound protected R2 path. Nipe can continue using its approved A4 art after calibrated field mapping.
- [ ] Make a separate **tenant-neutral reusable master** retaining the geometry/colors but with bound school header, motto, address, contact, logo and faint school watermark. Never place Nipe's logo, school text or watermark in another tenant's report.
- [ ] The same design family applies to Basic 1–6 and Basic 7–9 across current and future tenants. Extend to other ranges only when academically compatible with their existing report model; do not invent 50/50 assessment or 1–9 grades for early years or SHS without a school-approved scheme mapping.
- [ ] Store a versioned `canonical-a4-v1` layout contract and an explicit tenant/range template assignment. Never overwrite an individual school's approved custom template without an authorized change and audit record.
- [ ] Every report snapshot records the effective layout version and template checksum, so a historical PDF can be reproduced without unexpectedly changing its appearance.

### 4. Dynamic student identity, photo and school branding

- [ ] Read student identity, class, academic year, term and admission number through the authorized `get_report_editor` flow; never use sample PDF student data.
- [ ] Bind actual school logo, name, motto, address, phone and site from the signed-in tenant's registered configuration; blank optional fields should not leave stray demo text.
- [ ] Use the **existing authenticated** `api().downloadStudentPhoto(student.id,student.photo_url)` path. No public photo URLs or cross-tenant fallback.
- [ ] If a valid student image exists, place a small, proportionally cropped headshot in the unoccupied upper-right header area (indicative bounding box x≈511–566, y≈28–99 pt). Maintain sufficient contrast/clearance to school heading. Do not stretch or distort faces.
- [ ] If a photo is absent, unreadable, revoked, or inaccessible, render **no frame, icon, initials, “STUDENT PHOTO” label or broken-image symbol**. Restore the uninterrupted sample-style background in that exact area.
- [ ] Ensure the logo is not displaced when a photo appears. Handle long school names and long student names without overlapping identity fields; approved size reduction must not drop below the defined readable minimum.

### 5. Scores, classifications and table completeness

- [ ] Render the seven reference columns in the exact order and intended widths. Class score and exam score must each display their **saved weighted 50-point contribution**, not add or independently rescale already weighted SBA marks.
- [ ] Never alter raw TEST1, TEST2, GROUP, PROJECT or EXAM entries. Use saved `assessment_score_entries` / `subject_results` and currently certified grade and ranking data.
- [ ] Preserve true zero as `0`; missing/unentered must remain blank and must not masquerade as zero, failure or completed work. Where an RPC coalesces missing values to zero, add a read-only presence indicator after separate review rather than guessing.
- [ ] Display subject names from approved school assignments in the correct order. Do not hardcode the 9 sample subjects for other schools.
- [ ] A school with fewer than ten subjects retains blank table rows to preserve the sample's grid height; a school with more than ten subjects must not lose results. Use an approved continuation-page design with repeatable header/grid and footer, or a separately validated no-clipping layout.
- [ ] Report Grade, Position and Remarks are bound to saved backend results. Position must use valid ordinal formatting (`1st`, `2nd`, `3rd`, etc.) with a superscript if it matches the approved style. No fabricated placement for unpublished/incomplete reports.
- [ ] Text color in REMARKS must **exactly match** the corresponding grading-scale category; this is a required change from the current `drawCellText` default dark text.
- [ ] Grade-scale rows 1–9, percentage ranges, category text, and interpretation follow the approved school grading configuration. For a tenant with a different grading policy, preserve the visual treatment but render that school's real categories rather than misrepresent its grading rules.

### 6. Summary, comments, signature, verification and issue control

- [ ] Populate average, attendance `days_present / days_school_opened`, overall class position, attitude, conduct, interest, class-teacher comment, Principal comment, promotion and next-term reopening from authorized current report records.
- [ ] All comments must wrap inside their designated source-sized zones. Do not silently truncate important remarks; fail visibly or use an approved continuation block if content cannot fit.
- [ ] Blank optional fields remain truly empty after removing demo dot leaders if the source design treats them as fillable values.
- [ ] Never reuse the reference's demonstration QR or signature. A QR must encode the current authorized, non-revoked publication verification token and correct school identity.
- [ ] Apply optional versus mandatory Principal approval exactly as existing certified report-publication rules require. Only depict a valid Principal signature if approved and available; teacher-direct publication must not claim Principal approval.
- [ ] Preserve original and subsequently corrected published PDF revisions, audit events, checksum records and verification validity. Do **not** overwrite old certified PDFs automatically on template change.
- [ ] Report issue date must come from the verified publication timestamp where appropriate, not current device time for an already published report. No fake issuance information on drafts.

### 7. Shared preview, print, export and deployment path

- [ ] Keep `frontend/parity-reports.js` as the single authorized report action and `frontend/official-report-card-template.js` (or a successor wrapped behind the same interface) as the **one report document composer**. Do not make visually different HTML and PDF implementations.
- [ ] Use the same generated PDF blob for in-app PDF preview, manual print and downloaded file. Preserve a true A4 page, no Fit-to-Page distortion and no browser-added margins.
- [ ] Favor reusable PDF vector text, lines and real embedded images for smaller/searchable output. If rasterization remains temporarily necessary, use high-resolution rendering at a minimum equivalent to 200 DPI and check print fidelity at 300 DPI.
- [ ] The existing authenticated R2 template/photo access, certified RPCs, PDF.js fallback, error messages, QR verification and immutable publications remain intact.
- [ ] Ensure consistent output in Chrome/Edge desktop, Android WebView, browser printing, Microsoft print-to-PDF, the native Windows installer and mobile PDF viewers.
- [ ] Never copy private owner-provided reference PDF, any actual learner photo, signature, issued QR or tenant-identifying demo record into the public GitHub repository or publicly served assets.

### 8. Test matrix and precise release acceptance

| ID | Test | Pass threshold |
|---|---|---|
| RC-01 | Page geometry | A4 portrait at ~595.56×842.04 pt, no margin scaling; no spill or missing footer |
| RC-02 | Static visual comparison | Reference vs Nipe generated *constant regions* after masking permitted dynamic content: SSIM ≥0.98 at 200 DPI; heading/table/grid anchor drift ≤1.5 pt; no visibly misplaced field |
| RC-03 | Colors | Navy/blue/red and nine grade/remark colors match measured reference values within acceptable print raster tolerance (target ΔE ≤3 for solid fills) |
| RC-04 | Tenant branding | Two isolated synthetic school tenants receive own names, contacts, logos and watermarks, with zero copied Nipe branding on other tenant |
| RC-05 | Photograph present | Authorized real-size portrait is cropped proportionally and visible only in designated header zone; no overlap |
| RC-06 | Photograph absent | Completely blank unframed header photo region, no placeholder, broken icon or initials; source look preserved |
| RC-07 | Academic integrity | Raw SBA, weighted 50/50 split, total, grade, rank and report status equal certified backend snapshot; no PDF-initiated writes |
| RC-08 | Grade scale | All nine exact hex colors and corresponding REMARKS match; zeros and missing scores distinguishable |
| RC-09 | Subject counts | Test 0, 1, 9, 10 and 11+ subjects; no hidden/dropped records or clipped rows; appropriate blank/continuation behavior |
| RC-10 | Long content | Long student/school names, Twi/accented characters, multi-line comments, unusual dates; no collision or invisible truncation |
| RC-11 | Signature and QR | Draft/approved/teacher-direct/published/revoked states display authentic verification/approval only when valid |
| RC-12 | Output parity | Preview PDF, saved PDF and actual A4 printer output reproduce same artifact, checked at 200 and 300 DPI |
| RC-13 | Privacy | No sample name, admission number, demo signature, demo QR, student photo or sensitive file leaks outside allowed tenant |
| RC-14 | History | Existing published revisions stay unchanged; newly registered document versions have valid checksum, traceable design version and audit |
| RC-15 | Regression | All existing `official-report-card-template`, `report-student-photo-parity`, `report-card-workspace`, report-number, optional-Principal, SBA-score and publication verification tests remain green |
| RC-16 | Real owner UAT | An authorized Basic 3 Nipe draft and an issued report are visually compared with the uploaded sample; a second synthetic tenant proves system-wide branding isolation |

### 9. Acceptance artifacts and safe release order

1. Preserve the supplied reference PDF outside public GitHub; lock checksum and geometry. Create a tenant-neutral, blanked master with no embedded demo student or credential artifacts.
2. Implement a source-driven layout map, tenant-safe data binding, optional photo, grade colors and dynamic row handling. Require reviewers to inspect line-by-line field bounds.
3. Add automated **golden PDF renders** for two synthetic tenants, each with and without photos, at least three grades, and varying subject counts. Archive masked reference/diff PNGs and PDF checksums in CI artifacts only.
4. Run all existing UI/Worker/Neon synthetic validation and real Chromium/Android/Windows preview smoke. Keep the current published report workflow immutable.
5. Publish to restricted staging under the existing protected approval process. Confirm the stored source template used for the test matches the owner-provided PDF SHA, without publicizing the binary.
6. Require authorized owner **side-by-side visual acceptance** of the Nipe Basic 3 report and the second-tenant branding test before production approval.
7. Merge and release only after the protected production gates succeed. Existing historical published PDFs remain unchanged; any reissued report must use the certified, audited report-PDF lifecycle.

### 10. Explicit non-goals for this design PR

Do not change report grading policy, the source marks, school records, class assignment, report approval permissions, Paystack, licensing, Neon tenant data, R2 publication records or Windows/Android installer releases. Do not automatically deploy this document-only PR. Keep notification-system draft PR #298 and Android FCM draft PR #299 independent of the report-rendering work.

**Delivery definition:** The owner can place a newly generated Nipe report beside the supplied PDF and see the same A4 geometry, alignment, navy header, score grid, grading palette, comments/footer and reading guide, with only the legitimate bound school/student/report fields changing; a report from any other tenant matches the same visual language without revealing Nipe data.
