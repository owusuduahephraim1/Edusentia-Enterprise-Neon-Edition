# Edusentia Enterprise UI, Phase 3 | Leadership and teaching workspaces
**Date:** 3 December 2026. **Scope:** Principal, Class Teacher and Subject Teacher, with shared school leadership Teacher Library review.

## Change inventory
- \`frontend/enterprise-academic-roles-v3.css\` adds the next SBA-inspired presentation layer to Principal and teaching dashboards, Teacher Planning Library, teacher profile, class attendance and approval records. Preserves original “E” branding, tenant school logos, reusable phase-1 and phase-2 styles, authentication and loading animations.
- Principal dashboard offers direct **Review Lesson Plans** and **Review Report Cards** shortcuts, alongside existing Emergency Delegation. Both link to existing authorized navigation items; the server continues to decide access.
- Class and Subject Teacher dashboards offer the **Teacher Library** alongside existing My Subjects and Report Cards. Class Teacher continues to receive My Class and Attendance.
- The existing Teacher Library tablist is keyboard navigable through **Left/Right, Home and End**. Only the active tab is in the normal Tab sequence; focus returns to the selected tab after the existing render reload. There is no new data mutation or bypass.
- Teacher Library visual hierarchy: selected section, metrics, approved review records, teaching-day checkboxes, weekly lesson editor, teaching resources, templates, status, export controls and private file registers. Inaccessible or disabled sections remain protected by the original role and school settings.
- Attendance retains desktop registers, mobile learner cards, existing status controls and exact save semantics. Principal signature upload/removal retains its original preview, file format limits and backend authorization.
- The stylesheet is scoped to authenticated \`#appShell\` workspaces. Official academic PDF, certificate, transcript, ID-card templates, public pages and app sign-in are not restyled.
- The PWA cache generation is updated to \`edusentia-neon-v52-academic-roles-v3\`. Both changed scripts are explicitly cache-busted and the new CSS is precached.

## Reference implementation
Follow the certified Supabase UI parity principles documented in \`docs/CERTIFIED_UI_PARITY.md\`, keeping its deployment separate from the Neon production branch. The existing Supabase-compatible role/permission and report lifecycle workflows are left unchanged.

## Required acceptance checks
1. Existing Worker quality gate, Ghana CASS, SBA, Teacher Library and disposable PostgreSQL 17 integration suites must pass at the **exact merge commit**.
2. Run synthetic Chromium Teacher Library tests for both teacher and reviewer roles. Confirm role restrictions, original lesson-plan PDF and A4 output, day/date selection, approval deletion controls and unchanged API handlers.
3. Verify **real** Teacher Library tab keyboard transitions across teacher and Principal synthetic pages, with focus restored correctly; mouse and touch clicks must still work.
4. Run enterprise design browser tests for desktop and 390px mobile screens, including Principal, Class Teacher and Subject Teacher role-specific banners; no page-level horizontal overflow.
5. Confirm existing authenticated staff photographs, Principal signatures, classroom attendance, report card operations, Teacher Library lesson/scheme deletion, academic history and SBA results remain unchanged.
6. Deploy only through protected GitHub Pages workflow, with Worker Gate successful. No new services or data migrations.
7. Review actual user-role sessions after publication before declaring all specialist academic modules fully standardized.

## Reversal
Revert the dedicated stylesheet, script and service-worker version changes. The previous role navigation and appearance can be restored without a Neon schema migration or loss of school records.

## Next phase
Finance, parents/guardians and student self-service screens need equally careful, role-specific usability checks, followed by targeted refinements. Avoid global CSS overrides or a rewrite of all pages at once.
