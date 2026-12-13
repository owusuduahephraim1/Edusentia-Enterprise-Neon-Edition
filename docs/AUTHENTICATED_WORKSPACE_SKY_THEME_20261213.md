# Authenticated Edusentia Workspace Sky Theme
Date: 13 December 2026
Status: Source change; protected frontend release and verification required.

## Approved visual direction
The school owner selected the soft, blue, abstract dashboard treatment depicted in the supplied two dashboard design images. This change recreates **only the abstract background** as an original vector file rather than using an image of the dashboard containing fake figures or any learner names. The selected design has a white or pale-blue central canvas, flowing blue-to-indigo shapes concentrated toward the right, and crisp white data panels above the illustration.

## Universal scope
The same single reusable CSS is referenced by:
- `frontend/index.html`, for every authenticated school-tenant session, including System Administrator, Principal, Class Teacher, Subject Teacher, parents/guardians, accounts staff, other school roles and future registered school tenants.
- `frontend/platform-saas-admin.html`, for the authenticated Edusentia Platform Super Administrator control-plane workspace.

The background is rendered **only on** `#appShell .workspace` or `#paConsole .pa-workspace`. These parent consoles are hidden until successful login. Public pages, school registration, verification, payment callback, administrator access setup, and both login/MFA screens are excluded by the CSS selectors. School-specific marks, institutional branding and existing role menus remain unchanged.

No per-tenant records, configuration flags, database schema or role permissions are required. All future tenants inherit the design by loading the same platform frontend. Legacy `workspace-canvas.css` is intentionally overridden *after* the existing styles only for the signed-in workspace background.

## Semantic metric colour system
Pale, restrained colour fills preserve label readability:
- **Blue:** students, learners, children, classes and generic live operational information.
- **Green:** teachers, staff, attendance and completed/published actions.
- **Purple:** leadership, users/access management, subjects and analytical averages.
- **Amber:** report cards, submissions, pending reviews and decision queues.
- **Red:** only genuine errors or failed actions, not decoration.

School and platform dashboard cards use **real API metric values**, never sample figures from the design reference. The named academic-period status cells are Draft (blue), Submitted (amber), Approved (green) and Completion (purple). Standard white forms and data tables remain opaque, including dropdowns and controls.

## Responsive and accessibility behaviour
On desktop the decorative backdrop remains fixed while users navigate and scroll. On phones and tablets the illustration scrolls with content to avoid mobile fixed-background rendering issues. Screen readers receive the same content as before, forced-colour mode uses the system `Canvas` colour, and printed or generated document views remain white. The SVG has no remote URLs, embedded fonts, sample data or trademark marks.

## Release requirements
This is **frontend-only**. It must not cause a production Worker deploy, Neon migration, Paystack change, school record modification or tenant provision. Run `npm test`, `npm run verify:pages`, `npm run verify:no-supabase`, `npm run check:worker`, `node scripts/authenticated-workspace-sky-browser-smoke.mjs` and the existing multi-role Chromium/navigation checks. The theme-specific Chromium smoke uses a disposable local HTTP fixture with synthetic names/metrics, the exact CSS order from both application pages, desktop/mobile viewport checks, explicit login exclusion and print-background checks; no live tenant sign-in is used. Verify background and KPI colours visually in:
1. A school System Administrator workspace, including navigation to Report Cards, Users and Access, and a long table.
2. Assigned Class Teacher and Principal workspaces, including live report PDF preview.
3. Platform Super Administrator workspace, including login/MFA exclusion.
4. Narrow mobile viewports, forced colours, PDF/print and a new tenant using the same frontend.

The PWA service worker must precache the new local SVG and versioned stylesheet in its updated asset manifest. The existing certified v58 cache identifier remains unchanged because established suite contracts pin that identifier; changing the service-worker source and precache manifest causes updated assets to be installed. Deploy/verify both the authenticated school app at `app.edusentia.com` and any approved GitHub Pages public frontend only through the repository's existing protected frontend release controls. An ordinary source PR and green CI do not alone establish live deployment.
