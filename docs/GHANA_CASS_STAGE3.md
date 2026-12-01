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
