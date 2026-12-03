# Edusentia Enterprise Phase 7 | Sticky blue E-logo workspace headers
**Date:** 3 December 2026  
**Change type:** Presentation-only, all established workspaces

## Reason and scope
The current school-wide enterprise design system already renders each approved blue header in `#content .page-head`, using the white rounded E emblem and the blue gradient. The school header is **not** the white application `.topbar`, which is already sticky. In the Principal and Class Teacher screenshots, the blue headers are `Principal Dashboard` and `Student Directory` respectively. These disappear during long records scrolling even though the left navigation and white application bar remain.

The Phase 7 stylesheet `frontend/enterprise-sticky-headers-v7.css` gives those *existing* blue identity banners sticky positioning, rather than introducing new DOM or duplicating headers. It also covers `#paContent .pa-page-head` for Platform Super Admin. All school roles, subject teachers, system administrators, Principal, Parents/Guardians, Students, and Accounts Office inherit the same design without modifying access controls.

## Behavior
- On desktop, keep the navy E header visible immediately below the existing white topbar (9 px separation).
- On phones and tablets, keep a 6 px offset and compact the blue banner. Header action buttons remain reachable in a single horizontally scrollable row instead of consuming several rows on 390 px screens.
- The companion `enterprise-sticky-headers-v7.js` uses a **ResizeObserver**, not frequent scroll events, to measure actual height of school and Platform topbars, including when the Super Admin topbar wraps on small screens.
- Maintain the white E mark, existing descriptions, action buttons, navigation and role-protected content. Avoid overlaying dialogs and the higher-z-index white navigation bar.
- In print media, disable sticky positioning, so reports and printed school documents preserve normal flow.

## Validation
Run `scripts/enterprise-sticky-headers-v7-browser-smoke.mjs` in Chromium for 12 scenarios: Principal Dashboard, Teacher Student Directory, Accounts Office, and Platform Super Admin at 390, 768 and 1366 px. Validate rendered logo, computed sticky positioning, correct scroll offset under the measured topbar, no page-wide horizontal overflow, retained action buttons, and static print rules. Synthetic fixtures must not use real student data.

The existing CI still covers Worker, PostgreSQL, Teacher Planning Library, SBA score entry, Finance, protected school role screens, approved Nipe PDF and PDF.js recovery. This change contains **no changes** to Neon, Supabase, Cloudflare Worker/R2, lesson plans, approvals, finance ledger, school records or report-card PDFs.

## Caveat
This makes the standardized blue workspace identity header sticky. Other individual nonstandard page sections without the shared `.page-head` / `.pa-page-head` markup are not automatically made sticky. A real authenticated user should verify Principal and Class Teacher long-page scrolling after release.
