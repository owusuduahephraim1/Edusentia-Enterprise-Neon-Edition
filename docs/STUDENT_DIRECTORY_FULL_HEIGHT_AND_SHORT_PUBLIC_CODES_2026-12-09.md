# Edusentia Student Directory layout and short public code design
Date: 9 December 2026
Status: **Student Directory layout ready for CI. Short school/student identifiers are design-only, NOT a migration.**

## Source evidence and preserved Supabase reference
Reviewed the read-only archived Supabase reference in Library, including its original app.js student directory and identifier generation. The Supabase source remains unchanged.

The current certified Neon directory is implemented in frontend/parity-students.js. The narrow scroll panel results from generic max-height rules of approximately 300–420px in frontend/tenant-r40-v9-list-resilience.js and frontend/r40-v9.css. The screenshot shows the current students list stopping well above the viewport bottom.

Neon admission numbering is implemented in database/reference-compat/0049x_class_scoped_student_admission_numbers.sql and 0058_reusable_student_admission_numbers.sql; the shared division numbering is in 0080_shared_division_student_admission_numbers.sql. The student identifier root validation requires three uppercase letters followed by six digits. Existing canonical admissions reference real students in reports, finance, CSV, transcripts, access portals and verification. The reusable identifier generator can reassign a freed canonical admission number after removal.

## Implemented safe Student Directory improvement
- Add a unique accessible CSS class only to the Student Directory table wrapper. Its existing read-only list query, filters, roles, student actions, photos, ID fields, CSV and data backend remain untouched.
- New student-directory-viewport-scroll-v1.css allows the directory's internal scroll region to fill most of the remaining viewport height, rather than inheriting the generic 420px cap.
- The table heading remains sticky. Existing Expand list and Restore list toggles stay operational. Mobile viewport heights have their own breakpoints.
- Versioned HTML, PWA cache and strict live asset checks prevent stale CSS/JS.
- Synthetic Chromium checks cover 1440x900, 1366x800, 1024x768, 820x900, 390x844 and 320x640, including scrolling, sticky headings and reversible expand/restore.
- There are no database migrations, identifier updates, tenant routing or production data writes in this pull request.

## Public short identifiers: separate future feature, no live re-numbering
Proposed public examples are NIS26 for Nipe International School (only if its authoritative onboarding year is 2026), and NIS26-STU-CR1 for a first Crèche pupil under the new alias policy.

1. Keep the canonical master tenant_code (for example NIS-000001) and existing canonical admission_no (for example NIS000001-STU-CR001) unmodified. Introduce separate **public aliases**, backed by immutable internal tenant_id and student UUID mapping.
2. Derive the school acronym and two-digit original **onboarding registration year** server-side, not from the current academic year. Choose an explicit registration-vs-approval date rule before release.
3. **NIS26 is not globally unique** when another school shares acronym and year. Assign an atomic, unique, case-insensitive public school code with a stable, deterministic suffix if needed, such as NIS26-02. Never silently rename a published alias.
4. Student aliases require an independent, atomic, per-school serial and permanent assignment. Do **not** derive public suffixes by stripping zeros from canonical IDs: existing active-only numbering permits reuse after student removal, which could identify a different child.
5. Support dual school- and student-scoped lookup on public aliases and canonical IDs across login, search, CSV import/export, report cards, certificate and ID verification, transcripts, fee/finance references and secure guardian/student portals.
6. Protect existing reports, previous QR codes, historical aliases, archived admissions and audit trails; validate canonical input and alias input during a controlled transition. School administrators should see both codes during an opt-in migration before changing printed identifiers.
7. Test concurrency, acronym/year collisions, registration across a UTC year boundary, repeated archived/removed canonical numbers, student transfers, document signatures and multi-tenant isolation in a separate synthetic Neon QA database.
8. Only after independently verified QA and signed-off migration compatibility should a later PR implement the public-code backend, backfill and presentation rollout.

**Decision:** This PR changes ONLY Student Directory presentation, not school codes, student admissions or tenant records. Short public IDs are a scoped architecture proposal requiring separate explicit data-compatibility approval.

## Release safety
Do not run live student writes, enable billing or applicant onboarding, modify Nipe historical records or resume disaster recovery. Before claiming the directory layout is live, complete normal protected CI and production Pages release plus exact custom-host asset hashes and authenticated visual inspection.
