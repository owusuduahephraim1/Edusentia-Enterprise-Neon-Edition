# Ghana Education Standards | Edusentia Enterprise Neon Edition

## Scope and release boundary
This module introduces a **Ghana school standards readiness workspace**, not a government approval, WAEC candidate registration, official data exchange, or substitute for NaSIA SLIMS. It deliberately preserves the existing per-school Neon database, tenant-level authorization, school reports, financial records, grades, timetables, and teacher plans.

## Implemented and validated in repository CI
1. **School profiles:** Government or private ownership, one or more levels (Nursery 1–2, KG, Primary, JHS, SHS), region, district, circuit, GES/EMIS IDs, NaSIA reference and WAEC centre identifier. School leaders see the configuration; edits require the School System Administrator and MFA.
2. **Curriculum reference register:** Level and subject-scoped, linked to an actual published NaCCA source and optionally marked *reviewed by the school*. This does not claim NaCCA approval or copy/reproduce copyrighted curriculum works.
3. **Teacher Planning Library:** Read-only official curriculum directory and permitted local school mappings beside schemes and lesson plans. Teachers cannot write the school-wide Ghana policy.
4. **Assessment-policy recording:** Versioned, academic-year-scoped policy entries with source URL, school review status and validated assessment-component weights totaling 100%. **These entries do not silently change the existing grading engine.**
5. **School inspection readiness:** Local evidence register for licensing, governance, safeguarding, teaching plans, assessment quality, staff CPD, learner privacy, school improvement, candidate readiness and financial controls.
6. **Exam Records:** Active-term per-class enrolled count, published term reports, and potential report count gaps, with aggregate CSV export. Not student-level CASS, WAEC eligibility determination, or national system submission.
7. **Privacy and safety:** Original individual-school database isolation maintained. API edits have MFA, optimistic revision checks, bounded server-side validation and audit events. School readiness metrics have no student medical or individual result data. Principal view is read-only.
8. **Mobile usability:** Responsive cards, horizontally scrollable tabs and tables, and cache-busted static resources.

## Next separate development stages (not yet complete)
- Versioned, licensed, verified NaCCA content-standard and indicator catalogue per class/subject/cohort; integration with lesson generation and human approval.
- Exact Ghana examination rule profiles by education level and applicable academic year, with signed-off business rules in existing score/report workflows. Currently no mandated universal assessment split is assumed.
- Validated government-school financial-control and permissible-charge enforcement, without disrupting private-school fees.
- Full student-level WASSCE Form 1-3 CASS lineage with transfers, corrections, per-subject audit trails, and authorised WAEC-compatible export only after checking current specifications.
- BECE candidate validation, national school / EMIS administrative exports, district/circuit reporting, and official templates subject to verified GES/WAEC instructions.
- NTC licensing/CPD audit register integrated with staff profiles; NaSIA inspection evidence workflows, ownership, deadlines, sign-offs, retention rules.
- Real offline write queue and conflict resolution for attendance and school operations, following security review.
- Ghana DPC compliance assessment, privacy impact assessment, data retention and cross-school transfer controls.
- Official third-party portals, NaSIA SLIMS, WAEC and any government EMIS require explicit authorisation, public documentation or integration agreement; no connector credentials have been assumed.
- Pilot with at least one public Primary/JHS, one public SHS, and representative private schools to check workflows, grading, official templates, accessibility and connectivity before a Ghana-wide compliance claim.

## Important references
- NaCCA KG and Primary: https://nacca.gov.gh/learning-areas-subjects/new-standards-based-curriculum-2019/
- NaCCA Common Core JHS: https://nacca.gov.gh/common-core-programme-ccp/
- NaCCA secondary: https://nacca.gov.gh/secondary-education-curriculum/
- NaCCA SHS combinations: https://nacca.gov.gh/subject-combination-guidelines-secondary-education/
- WAEC CASS 2026 notice: https://waecgh.org/2026/09/04/important-notice-2/
- NaSIA: https://www.nasia.gov.gh/school-licensing/
- National Teaching Council: https://ntc.gov.gh/mandate/
- Data Protection Commission: https://dataprotection.org.gh/

## Safe acceptance checks
- Repository `npm run check` / `npm test` passes, including Ghana API, navigation, school profile and teacher/exam readiness tests.
- GitHub Pages deploy succeeds and the new `ghana-standards.js` / CSS assets load from the production shell.
- Cloudflare Worker build, tenant-schema verification and deploy all complete successfully.
- From a real school system-admin session with MFA: save a school profile with KG/Primary/JHS/SHS levels, refresh, then verify revision and persistence. From a principal account: confirm read-only viewing and aggregate CSV export.
- From a teacher account: verify curriculum sources are read-only and Teacher Library's normal scheme upload and PDF generation are unaffected.
- Verify a deliberate concurrent update returns HTTP 409 and cannot overwrite another admin's saved state.
- Compare a real school report class with the aggregate counts. A *potential gap* is only a screening indicator, not an examination registration rejection.
- Avoid any direct modification of live school grades or billing until separate approved government/private rules and tests are ready.

## Cross-border personal data and school onboarding
The current production Neon project is hosted in AWS US East (Ohio). Before onboarding Ghanaian schools with real learner, employee, guardian or medical records, school leadership and the Edusentia operator should document a Ghana Data Protection Act 843 compliance review. Include lawful purposes and notices, processor obligations and subprocessor locations, cross-border data transfer safeguards, access and retention rules, incident handling, and deletion or migration requirements. The existence of a technical platform does **not** establish Data Protection Commission approval.

## Deployment verification procedure
GitHub Pages deployment runs must start with one unambiguous `github-pages` artifact. Rerunning an entire failed job can create multiple artifacts with the same name in one workflow run; in that case create a fresh frontend-only deployment workflow run rather than reusing an ambiguous artifact. A successful worker release is independently verified by the Cloudflare Worker workflow. Always check the final production Pages status before telling schools the newest UI is live.

## Stage 2, Ghana mixed-level SHS and live academic alignment (2026-12-01)
Implemented by `0094_ghana_multilevel_shs.sql`, the Ghana Worker endpoint and academic school interface:
- A school originally created as a Basic/JHS institution may manage **SHS programmes** if its authenticated System Administrator has explicitly saved the Ghana Standards profile with a valid Government/Private ownership designation and `SHS` among enabled school levels. Existing SHS-only schools continue to work unchanged. SQL safeguards still require authenticated school leadership and valid licence entitlements; no original `school_settings` or learner records are modified.
- The *Academics → SHS Programmes* navigation now reflects the effective school offering, not merely the legacy institution type. The existing programme, level, subject mapping and learner assignment functions are retained.
- *Ghana School Standards → Curriculum* lists live school subject codes and shows those with no internally reviewed source link. The status is advisory and depends on source and level; it is not NaCCA approval.
- *Ghana School Standards → Assessments* compares the **real active Edusentia assessment schemes and weights** to the documentary policy register. A zero or non-100% actual scheme is highlighted; no grades, components, or existing scheme calculations are changed.
- A public or private combined JHS/SHS school must still complete real local admission, school year, curriculum, reporting and candidate-record validation; enabling an SHS module is not official accreditation.
- Official NaCCA key-phase reference: https://nacca.gov.gh/curriculum/ (KG phases 1, Primary phases 2–3, JHS phase 4, SHS phase 5).
- 2026 NaCCA regulatory information: https://nacca.gov.gh/ghanas-education-regulatory-bodies-national-council-for-curriculum-and-assessment-regulations-2026-l-i-2524/

The live academic-alignment endpoint uses the existing certified `public.subjects`, `public.assessment_schemes` and `public.assessment_components` records, not the unused foundation tables. A narrow, authenticated, school-leadership-only SQL function returns non-personal subject codes and assessment-component weights. The original `public.get_academic_configuration` response includes staff profile data, so it is intentionally not used to populate the Ghana readiness workspace.

The visible assessment cross-check now compares each actual assessment component's normalized name and weight against the documented same-name policy. Matching labels alone never qualify as a match; a reviewed policy must match every component before the screen marks it as aligned. The check is still advisory and does not establish cohort, year, subject or national regulatory approval.


## Nursery, operational counters and unified navigation polish (December 2026)

**School levels:** Nursery 1–2 can be selected and saved independently of KG 1–2 for a Ghana private or public early-childhood institution. Nursery is an **institutional pre-KG level**, not an invented NaCCA KG curricular phase. Nursery entries use a school early-childhood framework label. Official NaCCA basic education key phases begin at KG 1–2; the Nursery official-source reference points to the NaSIA preschool-registration guidance, not a made-up nursery syllabus.

**Operational readiness:** Previous Ghana readiness counters queried unused starter \`academics.*\` and \`app.students\` tables, showing five false zeros despite real school records. Migration 0097 adds a school-only, leadership-checked \`public.ghana_operational_readiness_counts()\` function with no direct SELECT grant on pupils or teachers to the Worker. All eight counters are aggregates of active, nondeleted \`public\` school records. The old school data and reports are untouched. A single-school tenant and role check plus restricted SQL function permissions prevent cross-school or guardian/teacher access. The existing Stage 3 postflight enforces the new migration, function, role security and grants.

At the isolated **Nipe** Neon school clone, the function returned 58 nondeleted active students, 3 active teachers, 14 active classes, 1 active assessment scheme, 9 nondeleted grading scales, 16 active subjects, 1 active academic year and 1 active term. The physical student table has 61 rows including 3 withdrawn/deleted rows, which must not count as active. A second school clone passed the same migration, ownership checks and read-only postflight. No new student or staff row was created by this update.

**Consistent workspace loading and feedback:** The existing school role shell already provides a full-page shimmer skeleton for normal and externally registered nav sections, from System Administrator and Principal to student, teacher, accounts and other role workspaces. The Ghana Standards page now uses that same full-page loading primitive. The standalone Platform Super Administrator console now invokes its equivalent grid-and-table skeleton for each navigation. Shared success toasts and school success messages, including the certified Student, Teacher and Principal record screens, animate out and clear after a short delay. The Platform console also clears successful operations with the same accessible fade. Important errors remain visible. CSS respects reduced-motion preferences.

**Release control:** All these are additive code and a narrow aggregate RPC. Do not deploy to production until exact-head Worker, PostgreSQL 17, Chromium, Teacher Library and backup/recovery checks pass and the repo owner authorizes the new PR merge. CASS remains school-disabled by default; no official WAEC interaction has been added.

Sources: https://nacca.gov.gh/curriculum/ and https://www.nasia.gov.gh/faq/
