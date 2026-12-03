# Edusentia Enterprise UI | Phase 6 role-by-role navigation acceptance
**Date:** 3 December 2026  
**Scope:** Accessibility correction and synthetic role navigation acceptance, preserving all business logic and tenant separation.

## Reference review and read-only source checks
The historical certified Supabase implementation remains the functional reference, not an additional runtime dependency of the Neon edition. Connected Supabase metadata inspection on 3 December 2026 found two active projects: the Edusentia SaaS Master r39 reference (102 public tables, all reported with RLS enabled) and Nipe International School (190 public tables, all reported with RLS enabled). These are **table metadata** results, not a review of the policy bodies, RPC behavior, or actual user journeys.

The separate Neon project `Edusentia-Enterprise-Neon-Edition` was discovered, with its default `main` branch. A direct database-table inspection could not complete because the Neon connection reported **missing authentication credentials**. No Neon DB schema or tenant records were changed or read. Full live Supabase-to-Neon feature parity is **not claimed**.

The stored certified UI reference `reference/certified-ui/`, existing `docs/CERTIFIED_UI_PARITY.md`, and Phases 1 to 5 GitHub implementation were reviewed before this scoped fix.

## Verified code issue and correction
Unlike the Super Admin's mobile menu, the school-side `#menuButton` only toggled the `.open` CSS class. It lacked `aria-controls` / `aria-expanded` and did not synchronize its accessible label or Escape handling. The school shell has now:
- `aria-controls="sidebar"`, initial `aria-expanded="false"` and an explicit *Open school navigation* label.
- One `setSchoolMobileNav(open)` function to synchronize the drawer, expanded state, and *Open/Close school navigation* label at mobile/tablet widths.
- The same closing function on normal view changes, externally registered role views, Escape, and a breakpoint resize.
- A lightweight class observer also synchronizes ARIA when existing Finance and Student Portal modules directly close the sidebar. Their workflow and finance code remain unchanged.
- Keyboard focus restoration to the trigger after Escape.

This is navigation presentation only, using the *existing* permitted navigation IDs and role gating. No new role route or permission is introduced.

## Automated acceptance
- Node contract test `tests/school-mobile-navigation-state-v6.test.mjs` verifies button semantics, state synchronization, all three navigation close pathways, retained permission checks, and application/PWA asset revisions.
- Real Chromium `scripts/enterprise-role-navigation-acceptance-v6.mjs` extracts the **actual production mobile-drawer functions** and immutable school role menu maps into synthetic browser fixtures. It covers 8 school roles (System Admin, Principal, Class Teacher, Subject Teacher, Accounts Office, Accountant, Parent/Guardian, Student) plus Platform Super Admin, each at **390 px, 768 px and 1366 px**. Total: **27 scenarios**.
- The browser checks click-to-open, `aria-expanded` and accessible labels, route-focus handoff, Escape-to-close and focus restoration, resize reset, role-specific menu IDs, JavaScript errors and page-wide horizontal overflow.
- Screenshots are captured from synthetic mobile fixtures only. No credentials, real students, payment data or authenticated school records are used.
- Existing Worker Quality Gate, Teacher Library, SBA, Finance, academic reports/PDF, and PostgreSQL integration tests remain mandatory.

## Remaining authenticated acceptance (not proven by synthetic CI)
| Role | Human acceptance checks using authorized test accounts |
| --- | --- |
| Platform Super Admin | Mobile menu, keyboard focus, protected registration/license/capacity actions, MFA challenge and audit access |
| School System Admin | Academic standards, curriculum, role settings, school profile, notifications, protection on destructive actions |
| Principal | Teacher-plan approval, attendance oversight, published reports, restricted deletion approval and SBA overview |
| Class Teacher | Assigned class, attendance, Teacher Planning Library, SBA score entry, subject/report permissions |
| Subject Teacher | Assigned subjects only, timetable, Teacher Library, SBA score entry and denied cross-class access |
| Accounts Office / Accountant | Finance tab keyboard flow, authorized transactions only, reversals and held accounts without data mutation during QA |
| Parent/Guardian | Linked children only, published results, fee statement visibility and privacy |
| Student | Own published results, attendance, timetable and protected account details |

Run a negative test using a second synthetic school to confirm *cross-school isolation*. Confirm actual authorization server-side, not simply hidden buttons. Test Android APK/WebView and Windows desktop presentation separately. Prefer disposable staging accounts and never expose real credentials in chat, CI logs or screenshots.

## Release gate and rollback
Merge only after Worker, Node tests, PostgreSQL integration, all Chromium cases, and screenshot review pass. Confirm post-merge Pages deployment and Worker Quality Gate. Roll back by reverting the Phase 6 `app.js` menu helper, `index.html` ARIA attributes and application version, service-worker app asset path, and tests; leave Neon, Supabase, Cloudflare Worker and all school records untouched.

**Explicit limitation:** This phase raises navigation accessibility quality but does not certify full WCAG compliance, real authenticated user acceptance or finance security.
