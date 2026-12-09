# Report Card Workspace: no horizontal assessment scrolling (9 December 2026)

## Observed issue and reference baseline

The live school screenshot shows the Report Card Workspace's Subject Results tab requiring a bottom scrollbar to see the EXAM component, Total and Grade. This is a **presentation** defect caused by the fixed-width five-column results table (`min-width:760px`) and all assessment chips in one unwrappable table cell.

Before modifying the Neon edition, the preserved Supabase reference zip at `/Edusentia-Enterprise/Core Reference/Supabase/Edusentia-Enterprise-supabase repository.zip` was reviewed. Its `app.js` `reportSubjectRow()` preserves component `raw_score` with `maximum_score`/`weight`; `recalculateSubject()` computes weighted totals. The reference archive was **not modified**.

## Implemented layout

The existing `renderReportEditor` now renders each subject as an **accessible responsive card**, while retaining `data-report-subject`, `data-component-id` and `data-report-initials` selectors used by the same authorized save logic. No data RPC, scoring calculation, authentication, reports workflow, database migration, PDF generation or tenant configuration is changed.

- Subject name, code and management mode appear in a compact header.
- TEST1, TEST2, GROUP, PROJECT, EXAM and future components wrap automatically into one or more rows, with fully visible values and weights. Long names wrap instead of extending the modal.
- Total, Grade and Teacher Initials remain visible in a dedicated summary region, aligned beside components at wide desktop sizes and beneath them on narrower devices.
- Native **vertical** scrolling continues for many subjects. The bottom **horizontal** scrollbar and the old minimum table width are removed from the subject results. At narrow mobile widths, tabs and actions wrap rather than forcing side-to-side scrolling.
- The read-only `SBA weighted marks` controls still display the same server-provided `weighted_score`. Editing raw scores remains confined to SBA Scores Entry. Non-SBA manual report controls continue to use raw values and their existing permissions.
- Save report, Print/Save PDF, comment editing, school approvals and the workflow history remain unchanged.

New scoped stylesheet `report-card-subject-cards-v10.css` is versioned in `index.html`, included in the PWA's bumped cache and SHA-verified against the live custom-domain release.

## Required verification

Existing real-Chromium report dialog test has been extended to **320, 390, 768, 1180, 1440 px** and must confirm:
- Every rendered component field and Teacher Initials input falls within the visible subject pane's horizontal bounds.
- No horizontal scrollWidth excess in tabs, subject pane, subject cards, component grids and summary grids.
- TEST1 20/20 weighted to 10, GROUP 38/40 weighted to 19, PROJECT 13/20 weighted to 6.5, with no score write-back.
- Existing report saving, unsaved-changes confirmation, dialog keyboard tabs and PDF controls still pass.
- All other generic Node, PostgreSQL and student safety checks pass.

**Production release condition:** merge only after successful CI and controlled authorization. Release read-only UI assets; do not alter Nipe student data, tenant assessment policy, production database, Paystack, applicant onboarding or disaster recovery. Post-release live asset hashes and authenticated visual check should be documented.
