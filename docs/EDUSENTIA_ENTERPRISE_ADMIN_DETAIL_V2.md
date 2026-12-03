# Edusentia Enterprise UI Modernization | Phase 2
**Scope:** Super Administrator management tables, secure dialogs and School System Administrator academic configuration workflows.

## Background and design alignment
Phase 1 created the uniform enterprise visual layer for every school role and the isolated platform control plane. This phase addresses deeper operational screens where admin teams must review substantial records and complete sensitive forms. Styling follows the original SBA Entry visual benchmark and existing certified Supabase reference layouts, but the Neon and Supabase implementations remain separate.

## Released interface behavior (frontend only)
1. **Platform Super Admin:** A list returned through the existing \`table(headers, rows)\` helper shows a browser-side **Find a record** input if it contains at least four returned rows. The input filters only currently displayed rows; no new server requests, role bypass, tenant data access, or export changes. A count shows *Showing X of Y records*, and an empty message appears for unmatched searches. Clearing the input restores all rows.
2. **Action integrity:** The table retains existing \`data-action\` identifiers, button elements, and delegated click handlers. Search does not remove DOM rows or change the underlying \`state.model\`. It uses \`hidden\` to filter presentation only. Approve/deny, provisioning, licensing, backup, MFA, package distribution, and permanent deletion logic are unchanged.
3. **Secure dialogs:** Super Admin management modals have more readable section headers, clearly separated warning, success and form areas, prominent controls, mobile single-column forms, and accessible keyboard focus. Server authorization and typed confirmations are untouched.
4. **Mobile wide tables:** Screen readers and touch users retain every original action column; a concise swipe/scroll cue appears at 720px and below. The cue is hidden during printing. No action button moves or disappears.
5. **School System Administrator:** Existing academic and institution management editors retain their authentic operations and validations but receive consistent professional section headers, form cards, control spacing, action placement, table framing and mobile form stacking. The module's existing dynamic CSS cannot accidentally override the scoped presentation due to selector specificity.
6. **Other school users:** Phase 1 shared styling continues to apply. Phase 2 does not impose system-admin-specific workflow changes on teachers, parents, pupils, or finance roles.
7. **Offline:** The new stylesheet is included in the school PWA service-worker cache, updated to \`edusentia-neon-v51-admin-detail-v2\`. The platform script is versioned at \`platform-admin-tables-v2\`.

## Privacy and data safety
This is a frontend/UI improvement. It does not alter Neon schemas, Supabase projects, Cloudflare Workers, teacher assignments, academic scores, report cards, MFA requirements, financial details, backup datasets, or PDF rendering. Platform record search is client-side and restricted to data the authenticated current-view renderer already receives.

## Release validation
- \`npm test\`, \`npm run check:worker\`, \`npm run verify:no-supabase\`, \`npm run verify:pages\`.
- Existing Teacher Library, SBA, and synthetic PostgreSQL CI checks.
- \`scripts/enterprise-design-system-browser-smoke.mjs\`: nine existing role/viewport cases.
- \`scripts/enterprise-admin-detail-browser-smoke.mjs\`: actual Super Admin table helper and local search, count, empty state, clearing, delegated row button, school configuration editor, responsive protected modal, school academic editor, no document overflow at 1366px and 390px. Uses synthetic records and *no live accounts*.
- Check the generated 4 desktop/mobile synthetic QA screenshots in the \`enterprise-admin-detail-v2-desktop-mobile\` workflow artifact.
- Code is safe to revert: remove the additional stylesheet references and the local table enhancements; no database migration.

## Future phases
The remaining role-specific detail screens such as Teacher Planning Library, score review, finance registers, parent communication and student results should receive focused ergonomic improvements with functional and visual acceptance checks, rather than blanket global CSS overrides. Pilot each on representative real role sessions with appropriate data authorization.
