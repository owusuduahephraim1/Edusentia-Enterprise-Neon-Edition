# Ghana Education Standards | Edusentia Enterprise Neon Edition

## Scope and release boundary
This module introduces a **Ghana school standards readiness workspace**, not a government approval, WAEC candidate registration, official data exchange, or substitute for NaSIA SLIMS. It deliberately preserves the existing per-school Neon database, tenant-level authorization, school reports, financial records, grades, timetables, and teacher plans.

## Implemented and validated in repository CI
1. **School profiles:** Government or private ownership, one or more levels (KG, Primary, JHS, SHS), region, district, circuit, GES/EMIS IDs, NaSIA reference and WAEC centre identifier. School leaders see the configuration; edits require the School System Administrator and MFA.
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
