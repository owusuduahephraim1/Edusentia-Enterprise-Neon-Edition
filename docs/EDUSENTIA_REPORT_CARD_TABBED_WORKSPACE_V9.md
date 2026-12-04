# Report Cards: Tabbed Workspace Popup (UX v9)

**Scope:** Frontend presentation only, December 4, 2026.  
**Production application:** `app.edusentia.com`

## Problem

The Class Teacher **Report Cards** list opens a student's assessment editor by inserting a full form, subject table, comments and history into an additional `#reportWorkspace` panel below the list. On desktop and mobile, staff must scroll a long page to find the fields and actions. This makes the otherwise polished enterprise design feel cluttered, especially for class teachers reviewing multiple reports.

## New interaction

Clicking **Open** now displays a native `<dialog>` on top of the current list rather than expanding the document underneath. The original list remains accessible once the popup is closed.

The popup retains the system's navy E-logo identity. Its header displays the student's name, admission number, class, term and status, with existing **Refresh**, **Print / Save PDF** and authorized published-PDF controls. Four small summary metrics display the *recorded* average (not fabricated zero marks), recorded subject count, attendance and authorized workflow status.

An accessible tab menu organizes the same original controls:

- **Overview:** automated attendance figures and editable attitude, conduct and interest.
- **Comments:** class-teacher and Principal comments, suggestions and existing permission rules.
- **Subject Results:** the exact existing score/component fields with their SBA read-only restrictions.
- **History:** recorded workflow events, read-only.

The original **Save report**, **Save principal comment**, permitted workflow transitions and **Delete draft** actions stay in a fixed footer. They still call the exact same certified RPCs, with unchanged permission and version checks. The dialog supports the Escape key, Arrow/Home/End tab navigation, an explicit Close button and confirmation when users attempt to close unsaved edits. Mobile screens use compact cards, horizontally reachable tabs and action buttons.

## Implementation

- `frontend/report-card-workspace-menu-v9.js`: creates the dialog; *reparents rather than clones* the original report form controls into tab panels; tracks unsaved changes; preserves the selected tab on save or workflow refresh. It does not call APIs or write data.
- `frontend/report-card-workspace-menu-v9.css`: responsive modal and action footer, using the established enterprise color system.
- `frontend/parity-reports.js`: swaps the inline editor opening with the dialog and calls the UI enhancement after rendering the existing authorized form.
- `frontend/index.html` and `frontend/service-worker.js`: load versioned assets in the correct order and precache them.
- `tests/report-card-workspace-menu-v9.test.mjs`: checks source integration, unchanged protected calls, keyboard tabs and PWA assets.
- `tests/fixtures/report-card-workspace-v9.html` and `scripts/report-card-workspace-v9-browser-smoke.mjs`: run genuine `parity-reports.js` against synthetic school data in Chromium at 390, 768, and 1440 pixels. Validate Open, tabs, original form submission and preservation of SBA score restrictions, accessible close behavior, print button, background list, and screenshots.

## Scope and safeguards

This feature **does not** change assessment formulas, SBA Scores Entry, term/class permissions, certification, Principal approval, official PDFs, QR verification, Neon PostgreSQL, Cloudflare Worker/R2 or backup data. Reuse the separate certified Supabase UI reference for behavior parity; do not mix databases.

The deferred **Production Backup and Disaster Recovery Phase 9** remains separate from this frontend UX iteration, which is internally labeled `v9`.

## Post-deployment acceptance

With an authorized Class Teacher account, open Report Cards, click **Open** on a Basic 3 draft and verify popup tabs instead of inline expansion. Check that a teacher comment can be saved, that recorded SBA components remain read-only, and that **Print / Save PDF** uses the existing protected template. Repeat with a permitted Principal account to verify approvals and published-report actions, and on a mobile browser to validate popup scrolling.
