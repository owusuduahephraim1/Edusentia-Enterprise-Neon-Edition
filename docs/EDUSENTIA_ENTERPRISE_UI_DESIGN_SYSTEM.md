# Edusentia Enterprise UI Design System | Phase 1

**Release scope:** Shared design standard across both live UI shells, without database or role/business-logic changes.

**Original reference:** The shipped SBA Scores Entry screen (\`frontend/sba-scores.css\`) establishes the standard for legible cards, professional brand colors, purposeful tables, balanced spacing, clear inputs and mobile-specific behavior. The existing premium and original Supabase reference interfaces remain intact.

## Integration

- The sole new presentation stylesheet is \`frontend/enterprise-design-system.css\`.
- Loaded **last** in \`frontend/index.html\` for all school roles, including System Administrator, Principal, Class Teacher, Subject Teacher, Accounts Office, Student and Parent/Guardian.
- Loaded **last** in \`frontend/platform-saas-admin.html\` for the separate Platform Super Administrator control plane.
- Both pages opt into the theme using \`body.eds-enterprise-ui\`. The selector confines changes to the authenticated \`#appShell\` / \`#paConsole\` DOM. Login forms, public pages, generated PDF documents and certificate/ID exports are intentionally not restyled.
- \`frontend/service-worker.js\` version is increased and the new file is precached, preserving offline school shell availability.
- Official original \`assets/edusentia-mark.svg\` is reused decoratively in unified page banners. School-specific logos remain in the tenant sidebar without alteration.

## Design contract

| Element | Standard | Constraint |
|---|---|---|
| Page titles | Professional navy-to-blue banner, official E icon in a separate white tile, white headings | Never changes routes, role visibility or academic data |
| Metric cards | 16px rounded, subtle borders, balanced typography, clear KPI emphasis | Never fabricates metrics or changes any calculation |
| Navigation | Preserves current role-specific button DOM, route order, active selection and mobile menu | Use existing permissions and loading animations |
| Tables | Readable header contrast, row padding, lightweight hover, horizontal scrolling on small devices | No destructive transforms or sticky table heads in PDF/document previews |
| Forms | Comfortable field spacing, labels, visible keyboard focus; checkbox/radio/file exempt | Existing validation, saving and server-side rules are authoritative |
| Messages | Existing fading success, persistent failure, security confirmation logic preserved | No success before server confirmation |
| Mobile | 390px phone layout and small breakpoints tested, no body-level horizontal overflow | Existing sidebar drawers still govern navigation |
| Accessibility | Focus visible, reduced motion and forced colors | Preserve skip links, labels, ARIA, MFA and screen readers |
| Offline | Included in existing school service-worker shell | No external CDN, font or third-party service added |
| Printing | Minimal neutral print overrides; existing print/PDF modules untouched | Do not apply app chrome styles to certificates, ID cards or academic report PDFs |

## Scope by role

- **Platform Super Administrator:** Overview, registrations, tenant lifecycle, student capacity, plans, packages, licensing, provisioning and health all share the layout language. The platform continues to use its independent \`platform-saas-admin.js\` and API endpoints.
- **School System Administrator:** Dashboard, teachers, students, academics, report cards, compliance, audit, settings and backup/restore share the design language. No change to school-only permission checks.
- **Principal:** Leadership dashboard, review, delegated operations and reports retain role-specific actions.
- **Class and Subject Teachers:** Class roster, attendance, Teacher Planning Library, new SBA and report cards retain their established specialized workflows; shared cards and headers blend visually.
- **Accounts Office, Parents/Guardians, Students:** Role-specific sections keep their simplified set of actions, with the same cards, typography and navigation hierarchy.

## Deployment checks

1. Existing Worker, Teacher Library, SBA, school modules and Ghana CASS tests must pass.
2. Run \`node scripts/enterprise-design-system-browser-smoke.mjs\` in GitHub Actions after installing pinned Playwright Chromium. It serves real repository CSS and official E SVG locally with no live credentials. Nine role/viewport cases cover Platform Super Admin; School System Admin desktop/mobile; Principal; Teacher; Accounts Office; Parent/Guardian; Student; Platform Admin mobile.
3. Review the four synthetic screenshots saved as the short-lived \`enterprise-ui-v1-desktop-mobile\` CI artifact. They demonstrate styling only; they are **not** screenshots of live school users or student records.
4. Confirm no horizontal document overflow at phone widths, visible focus, appropriate contrast, reduced motion, and working table-scrolling.
5. Deploy CSS/HTML/service-worker through existing GitHub Pages. No Neon migration, paid Cloudflare service or database write is required.

## Continued deep-workspace modernization

Phase 1 establishes common presentation standards; it is **not** a claim that every specialized form or every legacy extension has been rebuilt. Follow-up phases should target modules one by one, prioritizing user-reported problems, inconsistent data tables, mobile input forms and record-detail screens. Each phase must use the shared design layer plus targeted component CSS, with visual and functional tests before release. Avoid global \`!important\` rules and never restyle the official print document templates.

## Reversal

If necessary, remove the opt-in \`eds-enterprise-ui\` body class and stylesheet references in both HTML shells and revert the service-worker cache revision; this restores the prior visual layer without any database or user-record changes.
