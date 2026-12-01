# Ghana Stage 3: WASSCE 2027 continuity audit foundation

Status: **Repository foundation only, not deployed or connected to student records.**

## Authoritative source and limit
WAEC's official 4 September 2026 WASSCE-SC notice applies to the 2027 cohort (October 2024 to May 2027). It expects a full three-year recognised-school programme, CASS for every term/semester in Forms 1–3 on WAEC's portal, 7–8 CASS subjects with four core plus three or four electives, relevant transfer documentation and CASS from the previous school, and no prior WASSCE-SC attempt in 2024–2026. Source: https://waecgh.org/2026/09/04/important-notice-2/

WAEC's Student Transcript Portal FAQ notes incomplete assessments marked IC, permitted term/semester calendar differences, teacher/class permissions, and transfer authorisation: https://stpshs.waecgh.org/index.html

## Implemented in this branch
`worker/src/ghana-cass-readiness.mjs` contains a pure, bounded local-evidence checklist evaluator for the **2027 WASSCE-SC cohort only**. It detects missing Form 1–3 calendar periods, subject and combination gaps, missing/incomplete period assessments, evidence not reviewed, transfer documentation gaps, WAEC portal confirmation gaps and relevant previous attempts. It does not store or receive names, scores, official IDs or attachments.

`tests/ghana-cass-readiness.test.mjs` exercises complete, incomplete, transferred, duplicate, unconfirmed portal, unsupported cohort and previous-attempt cases.

The result is always `officialEligibility: "not_determined"`. A locally complete checklist is **not** confirmation by WAEC. No automatic WAEC data exchange or export is implemented.

## Required before connecting to live learners
1. Confirm exact current per-school Neon `public` schema and the approved student academic-history RPC contracts. Neon SQL inspection currently requires a valid database password.
2. Map relevant student, subject, assessment, CASS, cohort/term and transfer provenance records without copying or overwriting existing data. Do not treat published report cards as equivalent to WAEC-confirmed CASS.
3. Require MFA, school-tenant isolation, leadership/assigned-subject access controls, an audit trail, recorded source authority and tamper-evident correction history before persisting candidate-specific records.
4. Confirm school-specific periods and current WAEC rules for later cohorts. Do not apply the 2027 cohort requirements to 2028 onward.
5. Verify any official export specification/approval before creating one. Never automate official portal submissions without permitted credentials and authorisation.
6. Pilot exclusively using synthetic data and certify backup/recovery before any real school migration.

## Independence and parity
The Supabase school model remains read-only reference. The Neon edition continues on GitHub Pages, Cloudflare Workers, independent per-school Neon databases and Cloudflare R2. Existing school reports, finances, grades and teacher planning workflows are unchanged.

## Stage 3B: secured, read-only student academic evidence index (development branch)

The additive, school-local migration `database/reference-compat/0095_ghana_candidate_local_history.sql` defines `public.ghana_candidate_local_assessment_index(uuid)`. It reads the certified per-school `public.students`, `public.enrollments`, `public.student_reports`, `public.subject_results`, `public.assessment_score_entries`, `public.assessment_components`, `public.subjects`, `public.terms`, `public.academic_years` and `public.classes` relationships already documented in the Supabase reference and Neon compatibility SQL.

For each local academic period, it returns only school year, term, class, subject code/name, internal report status and counts of expected versus recorded assessment components, up to 200 records with a truncation flag. It never exposes grades, marks, names, date of birth, admission numbers, guardian data, health records or attachments. It includes historical years, not just the active term. If no report was ever created for a period, this index cannot infer it. An absent internal result is an investigatory signal, **not** evidence of missing WAEC data.

Security controls:

- `GET /api/ghana/candidate-local-index?student_id=<UUID>` is available only to authenticated School System Administrators and Principals with an MFA assurance level of at least 2.
- The SQL function independently verifies the authenticated user, selected tenant, role, MFA, licensed academic access, student-history permission, and valid student record.
- Function execution is revoked from `PUBLIC`; only `edusentia_worker_runtime` receives the explicit grant. Each individual access is recorded in the tenant audit ledger in the same SQL transaction as the read.
- The existing **Student Academic History** workspace offers an on-demand school-leadership review button for the selected learner. Teachers and guardians do not see it. A missing migration or authentication requirement produces an explicit error rather than a fabricated successful report.
- The routine does not alter grades, raw assessment entries, reports, enrolments, student lifecycle data, school policies or fees.

**Not yet complete:** This is **not** a WAEC CASS database and does not store prior-school CASS or approved official portal upload confirmations. The 2027 checklist engine remains deliberately separate from internal grade data. School calendars, subjects, transfer provenance, record corrections, official evidence status and authorised WAEC export require their own subsequent reviewed implementation.

**Integration gate:** Read-only Neon inspection via the connected Neon API failed because the database tool lacked a usable database password. The migration's SQL has been code-reviewed against the certified Supabase schema, but it has **not been executed or validated against a live Neon school database**. Do not merge or deploy until it passes isolated tenant SQL migration, 403/422 authorization, MFA, archived-term, audit, result-bounding, and backup/restore tests. Do not expose these records on a public verification endpoint.
