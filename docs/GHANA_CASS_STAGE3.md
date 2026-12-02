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

## Stage 3C: institution-controlled evidence register (draft branch)

### Added code
- `database/reference-compat/0096_ghana_cass_evidence_register.sql` adds isolated-school `public.ghana_cass_evidence_items` and append-only `public.ghana_cass_evidence_events`, with row-level security enabled and direct Worker table access revoked.
- `public.ghana_cass_evidence_list(uuid, integer)` is a bounded, MFA-checked, school-leadership-only viewer for a selected student. It reports at most 150 entries and marks truncation.
- `public.ghana_cass_evidence_action(text, jsonb)` permits School System Administrators to create, revise, and submit school evidence. Principals can independently mark submitted present records as *school reviewed* or return records for correction with a reason.
- Optimistic per-record revisions and row locking reject stale changes. A correction requires a documented explanation. Every create, revision, submission, school review, and return appends an event containing old/new snapshots and the actor.
- A trigger prevents UPDATE or DELETE of existing audit events. Reviewed evidence cannot be overwritten by an administrator; it must first be returned for correction by the Principal.
- The authenticated `/api/ghana/cass-evidence` endpoints are only available with leadership roles and MFA. An on-demand WASSCE 2027 evidence register is now available in the existing Student Academic History interface for qualifying SHS leadership.

### What the register records
For one school-owned learner and the explicitly documented 2027 WASSCE-SC cohort, the register captures Form 1–3 period labels, subject codes, evidence type, present/incomplete/missing/unverified status, source-school code for prior-school evidence, local evidence reference, review notes and school approval state. Evidence types are local assessment, previous-school CASS, transfer authorisation, and a *school-claimed portal acknowledgement*. The system does not ingest grades or store WAEC credentials in this register.

**Important:** `portal_claim` only means a school staff member documented an acknowledgement. It does **not** prove upload to or acceptance by WAEC. Both read and write RPCs explicitly return `official_eligibility: "not_determined"` and `waec_portal_verified: false`. No official integration, WAEC export or candidate registration has been implemented.

The WAEC 4 September 2026 notice requires three-year school candidate progression, CASS each term/semester in Form 1–3, relevant transfers, 7–8 subjects (four core + three/four elective), and no WASSCE-SC attempts in 2024–2026 for its 2027 cohort: https://waecgh.org/2026/09/04/important-notice-2/ . WAEC maintains its own Student Transcript Portal and manual: https://stpshs.waecgh.org/index.html .

### Verification and production hold
The independent `.github/workflows/ghana-cass-evidence-ci.yml` runs the **actual migration** against disposable PostgreSQL 17 with fake school and student IDs, checks migration replay and tests MFA, role segregation, school isolation, revision conflicts, correction reasons, event immutability and no WAEC eligibility claim. `npm test` also checks the code contracts.

This is still a **draft development feature**. The Neon connector can access school databases when explicitly given the school database name and its authorized login role. Migrations **0095 and 0096 have now been installed and replayed on the temporary nonproduction Neon branch only**, with read-only preflight, postflight, and no-session ACL tests passing. They have **not** been applied to either live school database, and no student academic records were read or changed. Before release:
1. Confirm all tables, grants, pre-existing migrations and protected backups against the actual per-school Neon database.
2. Complete an authenticated nonproduction school QA session with a distinct Administrator and Principal, including archived student, school transfer and read-only licence scenarios. The full role/action flow is already tested with synthetic PostgreSQL 17 and Chromium; the isolated Neon school clone has been validated at the SQL migration, metadata/ACL and unauthenticated-denial levels.
3. Review tenant-level roles/MFA and the Data Protection Act 843 assessment for holding student evidence, actor IDs and immutable revision snapshots.
4. Test the real browser interactions with both a School System Administrator and a distinct Principal, including corrections and multiple simultaneous edits.
5. Obtain signed-off official specifications and authorization before designing any WAEC export or portal connection.
6. Confirm Teacher Library and unrelated school functionalities remain green before release.

No learner grades, existing reports, finances, or current school operations should change because of these migrations. Never identify Edusentia school review status as official WAEC validation.


## Stage 3D: Isolated-school preflight and security compatibility gate

The current Worker **actually routes authenticated schools to separately named Neon databases**, using the server-side tenant directory and \`tenantDb(env, ctx.databaseName)\`. Some historical architecture documents describe an earlier shared-database approach; those descriptions do not override the live isolated-school routing code.

The certified Supabase academic tables are mirrored into each isolated school's Neon database and do **not** contain \`tenant_id\` on every student-related row. Therefore both Stage 3 migrations now require exactly **one** entry in \`app.tenants\` and require its ID to match the authenticated \`app.current_tenant_id()\`. Every protected historical read, CASS evidence list, and CASS evidence write rejects a missing, different or multiple-school database context. This is a release safeguard, not a claim that historical Supabase table names are multi-tenant aware.

The Stage 3 release gate consists of two **read-only** SQL scripts:

1. \`database/reference-compat/verify-ghana-stage3-before-readonly.sql\` checks original school academic columns, tenant count, required SQL functions including \`audit.record_auth_event(uuid,uuid,text,jsonb)\`, Worker runtime role restrictions and the existing audit EXECUTE grant. It does not read individual school or learner records.
2. \`database/reference-compat/verify-ghana-stage3-after-readonly.sql\` confirms migration ledger entries, protected Worker-only SQL functions, no PUBLIC EXECUTE, no direct Worker table privileges, RLS on both CASS tables and an enabled immutable-history trigger. It likewise does not read individual school or learner records.

Both scripts are integrated into the disposable **PostgreSQL 17** CI job and cannot modify school data. A separate \`tests/fixtures/ghana-stage3-tenant-boundary-test.sql\` deliberately inserts a second **synthetic** tenant inside a rollback-only transaction and verifies that all three Stage 3 academic/CASS APIs fail closed. It then confirms the original one-school context is unchanged.

For an eventual authorised, isolated nonproduction Neon school release, the correct order is **confirm backup and branch isolation, run preflight, review results, apply 0095 and 0096 on the nonproduction branch only, run postflight, perform real MFA/role/tenant browser tests, and obtain release approval**. The isolated Neon test-branch migration and read-only preflight/postflight are complete as described in Stage 3F. Actual production deployment, verified Principal/admin MFA browser sessions and privacy sign-off remain outstanding. Do not supply database passwords in chat or run the commands against production by default.


## Stage 3E: On-demand school-entered evidence summary and safe review UX

The existing authorised Student Academic History panel now includes a bounded, **read-only summary** of the 2027 evidence items already returned to school leadership. For each of **Form 1, Form 2 and Form 3**, it displays:

- Number of ledger items entered for that form, regardless of status.
- Number of ledger items submitted for independent Principal review.
- Number of items marked \`school_reviewed\` whose local evidence condition is \`present\`.

The same summary identifies the count of transfer or previous-school reference records and the count of **unverified school-entered portal claims**. **It does not calculate academic completeness**: there is no assumption about school terms, subjects, the number of CASS submissions required, portal verification, individual examination registration, or official eligibility. A missing ledger row cannot be interpreted as a missing student assessment. When the 150-row bounded response is truncated, the UI expressly warns that all counts cover the **displayed subset** only.

A failed school review or correction now leaves the table visible, displays a non-destructive error, and re-enables the original action for retry. A **Refresh school evidence** control reloads latest revisions after another school officer has changed a record. Cancelling a revision clears all prefilled form data, returns evidence condition to \`unverified\`, and restores the default evidence type. The column describing \`event_count\` is labeled **Audit events**, instead of incorrectly calling that count **Revisions**.

The existing synthetic Chromium test now covers Form 1–3 counts, the difference between submitted and school-reviewed records, multi-form and truncated previews, a failed Principal review without clearing the table, and safe revision cancellation. These remain draft-branch/browser-only checks and cannot substitute for actual MFA and school isolation testing against a nonproduction Neon database.


## Stage 3F: Actual Neon branch rehearsal and production rollout safeguard (2 December 2026)

**Target isolation:** Neon project \`calm-grass-25059501\`; temporary nondefault branch \`validation/ghana-stage3-release-20261202\` (\`br-twilight-butterfly-b5lr3il4\`), created from the current default branch \`main\`. It has a minimum-sized compute with rapid suspension and is configured to **expire automatically on 5 December 2026 at 03:00 UTC**. Its QA target was the copied \`edusentia_nis_000001\` school database. This is **not a production deployment**, and the application was never redirected to the temporary branch.

The Neon SQL connector initially selected a no-login provisioning role. Supplying an exact \`database_name\` and an authorized \`role_name\` allowed read-only metadata checks on the genuine isolated school schema **without revealing a database password**. An apparent zero-row \`app.tenants\` response was traced to the existing RLS rule \`id = app.current_tenant_id()\`: an unscoped Worker session cannot see school rows. The maintenance role and a separately checked read-only scoped query confirmed exactly one tenant exists in the isolated school database. **Do not insert a second tenant or weaken this RLS policy to fix an unscoped query.**

**Verified on the isolated Neon branch:**

- The real database had its expected prior Ghana Stage 3 prerequisite (\`0094_ghana_multilevel_shs\`), academic schema, restricted Worker audit RPC and existing tenant identity.
- The read-only \`verify-ghana-stage3-before-readonly.sql\` check passed.
- The **production-identical SQL** for 0095 and 0096 applied transactionally to the isolated NIS branch, using all 24 actual top-level SQL statements. A second complete application also succeeded, demonstrating safe replay on real Neon PostgreSQL.
- The cloned **WWM** onboarding-school database on the same isolated Neon branch also passed the read-only preflight, applied the exact same 24 statements transactionally and passed the read-only postflight. The migration rehearsal therefore covers **both active school database schemas**, without modifying either live database.
- The read-only \`verify-ghana-stage3-after-readonly.sql\` check passed, confirming both migration versions, Worker-only RPC grants, school evidence tables with RLS enabled and a nonmodifiable event history trigger.
- Using the nonowner school Worker login without a signed-in school context, the historical assessment read, CASS listing and CASS action all correctly returned authorization errors. The Worker login had **no direct SELECT or INSERT access** to the new school evidence tables or direct SELECT to the audit-event table, while protected RPC execution remained available.
- A controlled **rollback-only test inside the actual Neon staging school database** created synthetic Administrator/Principal identities and a fake learner, prepared previous-school evidence, submitted it, had a distinct Principal review it, and verified the three audit events and explicit WAEC non-certification status. The test deliberately raised and caught a rollback sentinel inside its transaction. A separate read-only query confirmed **zero** synthetic user, learner, evidence or audit rows remained.
- PostgreSQL 17 synthetic role-split/correction/history checks, Chromium CASS interface checks, Teacher Library Chromium/A4 PDF checks and Worker quality tests remain mandatory CI gates.

**Verified production backup policy without changing production:**

- The control plane listed two isolated-ready active schools: NIS and WWM.
- NIS had a current verified, encrypted full-school backup with a recorded passed restoration test according to the existing production backup SQL gate at verification time.
- WWM did **not** have a comparable recent backup, but a full read-only inventory of all \`public\` tables passed the existing **strict onboarding-only exception**, including permitted bootstrap-record limits. Any new operational row or change beyond those limits disqualifies the exception.
- The backup gate must be **rerun at actual deployment**; 72-hour backup validity is time-sensitive. Neither result authorizes unreviewed production deployment.

**Enforced release ordering:** The operational installer now runs the read-only **preflight before 0095** on already provisioned school databases, applies 0095 then 0096, and runs the read-only **postflight afterward**. The deliberately empty \`edusentia_tenant_template\` is exempted **only from the one-tenant preflight** during provisioning; its post-migration security checks remain mandatory. The \`deploy-worker.yml\` production workflow additionally runs \`scripts/verify-ghana-production-readiness.mjs\` across **all active isolated school databases** after migrations and before any live Worker deployment. It reuses the existing verified production database identity and bounded backup/recovery checks and introduces no new credentials or optional paid platform dependency.

**Still required for a live release:** supervised sign-in and MFA checks with independent real school administrators, principal approval and conflict handling on a controlled staging school; confirmation of local data retention and Ghana Data Protection Act obligations for audit snapshots; an approved rollout/rollback owner and a current backup/recovery gate at the exact release moment. Because these cannot be established by static tests or database metadata alone, PR #86 remains **draft, unmerged and undeployed**. No WAEC-approved electronic CASS portal integration or official candidate eligibility verification is claimed.


**Additional official curriculum governance reference:** NaCCA's *Education Regulatory Bodies (National Council for Curriculum and Assessment) Regulations, 2026 (L.I. 2524)* are linked within the Ghana Standards workspace for KG, Primary, JHS and SHS: https://nacca.gov.gh/ghanas-education-regulatory-bodies-national-council-for-curriculum-and-assessment-regulations-2026-l-i-2524/ . Showing an official source is **not** a regulatory approval or automatic compliance determination. Learner personal-data retention and immutable audit snapshots require a documented retention and lawful-processing decision before production activation.


## Stage 3G: Ghana Act 843 privacy and default-off school activation

Ghana's Data Protection Act, 2012 (Act 843), including sections 19, 22, 24 and 28, requires appropriate personal-data minimisation, specific purpose, justified retention and safeguards. See the [Data Protection Commission's official compliance guidance](https://dpc.gov.gh/compliance/) and [self-assessment](https://dpc.gov.gh/self-assessment-compliance-tool/). Neither a school-entered reference nor an Edusentia setting proves compliance or regulator approval.

**New security defaults:**
- In \`ghana_standards\`, the \`cassPilot\` object defaults to \`{enabled:false,policyReference:"",approvalReference:""}\`. Its absence in existing schools is treated as **disabled**.
- The School System Administrator must sign in with verified MFA, select an SHS-equipped school ownership model, explicitly enable the school-only 2027 evidence pilot and enter at least 12 characters for both the **privacy and retention policy reference** and **school management approval reference**.
- The existing Ghana School Standards save keeps its optimistic revision lock. The audit log records that the activation setting changed, but does **not** include a policy document or user-entered reference text.
- Both the Worker API and the protected Neon \`ghana_cass_evidence_list\` and \`ghana_cass_evidence_action\` functions independently reject reads/writes if activation or either reference is missing. School academic-history reads remain separately permission-controlled.
- The Student Academic History interface shows an informational **Not activated** panel rather than the 2027 CASS evidence editor until the school has enabled its pilot with both references.
- Existing evidence and audit records are not automatically deleted by deactivation. Deactivation prevents further access via the protected CASS interface; the school still needs a separate authorised data-subject request, retention and lawful disposal procedure. **Do not imply that the system already implements automated permanent retention expiry or deletion**, especially for append-only audit snapshots.
- The school approval is an internal attestation. The school/controller must validate the lawful processing purpose, retention schedule, information notices, applicable transfers and disposal exceptions before enabling it. A disabled pilot is **not** a certificate of DPC compliance.

Validation adds synthetic PostgreSQL tests proving a disabled pilot cannot write and a missing policy reference prevents evidence reads, browser tests proving the evidence panel remains inaccessible until activation, and default-off contract tests. This gate is not a substitute for supervised independent Principal/Administrator MFA acceptance before a live school's CASS register is activated. A dormant, default-off deployment can be approved separately without requiring another Neon branch or public staging environment.


### Stage 3G isolated Neon verification

The updated privacy-activation guard was installed (idempotent replay of the production SQL migration) on **both** cloned NIS and WWM databases in the temporary validation branch, not production. Both passed the updated read-only postflight, including checking that the protected SQL functions still contain the school opt-in and policy-reference requirements.

A separate rollback-only test in the cloned NIS database checked the complete sequence: disabled pilot denies evidence creation; enabled pilot without policy references denies reads; documented synthetic approval permits an Administrator to prepare evidence and a different Principal to review it; an attempted Principal submission is refused; the audit event count is three, while WAEC verification remains false. A read-only follow-up confirmed **zero synthetic students, users, evidence or event rows remained**, and the school activation remained off.

The formal **blank** school privacy, MFA pilot and production go/no-go record is [GHANA_CASS_2027_RELEASE_APPROVAL.md](GHANA_CASS_2027_RELEASE_APPROVAL.md). No checklist boxes or approvals have been assumed completed. That document defines the remaining supervised and school-owned steps before a live merge or production activation.
