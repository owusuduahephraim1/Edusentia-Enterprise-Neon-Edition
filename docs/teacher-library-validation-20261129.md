# Teacher Library database validation record (29 November 2026)

## Scope

- Feature branch: `feature/teacher-planning-library-20261128`, draft pull request #55.
- Neon project: `calm-grass-25059501`.
- Isolated test branch: `validation/teacher-library-20261129` (`br-lingering-snow-b5xign77`), cloned from the main branch. The test compute was created with 0.25 CU bounds and 300-second inactivity suspension.
- Tenant databases copied onto the branch: `edusentia_wwm_000003` (unpopulated curriculum), `edusentia_nis_000001` (populated curriculum and teacher assignments).
- Supabase reference: **read-only**, inspected for corresponding educational data structures. No Supabase migrations or edits were applied.
- Production Neon databases, production Worker, production GitHub Pages: **unchanged**.

## Migration checks (PASS)

Applied the full SQL migrations as individual PostgreSQL statements within atomic transactions in dependency order, using the Neon application schema owner:

1. `0089_teacher_planning_library.sql`: 53 top-level statements.
2. `0090_teacher_planning_library_api.sql`: 5 top-level statements.
3. `0091_teacher_library_resources_ai_archive.sql`: 8 top-level statements.

All three succeeded on both isolated tenant databases. Migration version entries were confirmed.

The reproducible read-only verification file `database/reference-compat/verify-teacher-library-readonly.sql` then passed against both databases. It checks presence of all three migration versions; RLS enabled on all eight new tables; no direct SELECT/INSERT/UPDATE/DELETE grants for `edusentia_worker_runtime`; and EXECUTE authorization for both RPC endpoints.

## Restricted Worker role workflow checks (PASS)

Tests used authenticated request context simulated through `app.set_request_context` with `edusentia_worker_runtime`. Synthetic QA scheme/lesson/resource rows were written **only on the isolated clone**.

| Scenario | Expected | Result |
| --- | --- | --- |
| Teacher loads assigned class/subject and term context | Allowed, scoped | PASS |
| Principal loads school-wide context | Allowed | PASS |
| Teacher receives permission to upload assigned scheme | Allowed | PASS |
| Teacher registers scheme and verifies one week | Allowed | PASS |
| Teacher creates an in-term lesson draft | Allowed | PASS |
| Teacher submits draft; principal approves | Allowed | PASS |
| Approved plan archived with audit event | Allowed | PASS |
| Export event recorded | Allowed | PASS |
| Resource registration with R2-key metadata | Allowed | PASS |
| Principal downloads resource descriptor | Allowed | PASS |
| Resource archive removes download access | Denied after archive | PASS |
| Unassigned teacher views another teacher's scheme | Hidden | PASS |
| Unassigned teacher downloads another scheme | Denied | PASS |
| Unassigned teacher uploads for another teacher's assignment | Denied | PASS |
| Teacher reviews their own draft | Denied | PASS |
| Principal reviews an unsubmitted draft | Denied | PASS |
| Archived lesson modification | Denied | PASS |
| Lesson date outside academic term | Denied | PASS |
| Plan for unconfirmed curriculum week | Denied | PASS |
| Archiving an unapproved draft | Denied | PASS |
| Library disabled by leadership; teacher write attempted | Denied | PASS |
| Teacher attempts to enable school AI setting | Denied | PASS |
| AI disabled; teacher attempts authorization | Denied | PASS |
| AI enabled; teacher authorized for verified week | Allowed | PASS |
| Daily AI authorization cap reaches 20 | Counter equals 20 | PASS |
| 21st daily AI authorization | Denied | PASS |
| Cross-tenant scheme context | Hidden | PASS |

Leadership AI and Library settings were restored after the tests. AI authorization tests did **not** perform Cloudflare inference or incur test AI usage via the Worker binding.

## Additional release hardening and test coverage

- Both privileged RPC functions now **require** `app.current_tenant_id()` to identify an existing `app.tenants` row in the connected isolated school database. Cross-school tenant claims are rejected with SQLSTATE `42501`.
- The teacher Library is **disabled by default** until a Principal or System Administrator opts in, consistent with migration 0089. The teacher interface shows an approval notice rather than upload or generation controls.
- Reapplied the updated 0090 and 0091 functions successfully in both isolated test databases.
- On the populated NIS copy, verified disabled-library writes are denied, matched tenant context succeeds, mismatched tenant claims are denied by both RPCs and leadership can re-enable the Library.
- Node-level Worker HTTP integration tests now mock Cloudflare R2 and AI to exercise private upload/download boundaries, malformed file signatures, UTF-8 validation, AI inference response handling and invalid AI responses.
- Added role-sensitive frontend rendering checks for disabled teachers, enabled teachers and principals. These are simulated DOM tests, **not full browser tests**.
- Added a Cloudflare Wrangler `deploy --dry-run` bundle step in the pull-request CI to validate the Worker build without releasing it.

## Automated GitHub checks

The Teacher Library validation and Worker Quality Gate workflows passed on the preceding feature changes. Re-run both on the final documentation commit.

## Browser-rendered and Cloudflare staging gates

- Headless **Chromium 1.65.1** now renders the actual Teacher Library JavaScript and canvas-based A4 PDF writer with synthetic academic records. Checks include leadership-disabled notice, mobile workspace section navigation, an editable weekly plan, generated PDF signature and A4 media size, resources tab and principal settings. This is a real browser test with **mocked API records**, not a real school login.
- PR CI includes isolated Worker and Cloudflare staging environment **Wrangler dry-run bundles**. These commands do not publish Workers or touch R2.
- The feature branch includes an explicit Cloudflare `staging` environment with a separate Worker name, private R2 bucket, isolated session cookie, disabled cron jobs and no paid AI binding.
- A guarded GitHub Actions staging workflow can deploy only the staging environment and test real remote R2 put/get/delete plus public/unauthenticated Worker HTTP security. It requires distinct **restricted Worker** and **maintenance** Neon database credentials, staging-only Cloudflare credentials, an existing staging bucket and a protected GitHub environment.
- Before PR merge, GitHub requires explicit repository variable `TEACHER_STAGING_PR_ENABLED=true` to enable the same-repository staging PR job. The default state is **skipped**. Manual `workflow_dispatch` is available once the workflow exists on the default branch. Full setup: `docs/teacher-library-staging-runbook.md`.
- **No remote Cloudflare staging deployment has been claimed.** No staging credentials have been installed or verified through this conversation, and no remote staging success run is recorded.

## Staging data-safety blocker discovered 29 November 2026

A read-only audit of the existing **private Neon validation branch** confirmed that it was copied from production. Aggregate checks found 61 students in one school tenant, six master login-directory entries, and multiple additional tenant databases on the cloned branch. These are **not synthetic test records**. The branch remains suitable for internal database compatibility tests but **must not** be connected to a publicly accessible Cloudflare staging Worker in its current state.

The staging workflow now executes `scripts/verify-teacher-staging-data.mjs` before deployment. Its eight read-only checks reject unexpected tenant databases, non-QA tenant registrations, prior school registrations, non-synthetic login-directory accounts, student records in both public and legacy tables, non-synthetic auth users, and non-synthetic profile names. Missing or invalid results fail closed. This test is expected to fail against the copied branch, preventing public exposure.

A clean, synthetic-only staging database and fresh account credentials are prerequisites for real Cloudflare staging. The staging runbook now documents this restriction. Even a passing aggregate check requires manual review of all staging data for inadvertent personal information.

## Remaining release gates

1. Validate actual Cloudflare R2 object upload, content signatures, download authorization and tenant isolation through a **non-production Worker preview**.
2. Exercise the school UI on desktop and mobile; verify PDF scheme text extraction, weekly confirmation, timetable-derived periods, PDF layout export, principal review, CSV and archive.
3. Exercise Cloudflare Workers AI only if billing and model usage are authorized, with opt-in behavior verified; AI suggestions are never saved automatically.
4. Validate the **existing** provisioning maintenance scripts (`database/tenant-template/install.sh` and `scripts/update-parity-tenant-template.sh`) on the intended staging environment. They already unlock the protected `edusentia_tenant_template`, apply `install-operational-parity.sh`, then relock it. The catalog confirms `pg_database.datallowconn=false`, so direct manual access is not an acceptable substitute.
5. Verify a restore-tested backup and precise school-by-school rollout sequence.
6. Merge draft PR and deploy Worker/Pages only after staging QA and explicit production target approval.

## Free GitHub Actions PostgreSQL 17 integration (29 November 2026)

GitHub Actions now includes an additional, fully credential-free job using an ephemeral `postgres:17-alpine` service container. The job applies the exact three feature SQL migrations to a minimal **synthetic-only** academic schema (no copied school or pupil records). SQL RPC tests then exercise:
- disabled-by-default access and Principal enablement;
- assigned vs unassigned teacher and mismatched tenant rejection;
- scheme registration, weekly curriculum confirmation and dated lesson generation;
- teacher submission, restricted Principal approval and auditing;
- teaching resource metadata registration, authorized download lookup and archive;
- approved lesson archive, direct-table privilege denial and AI disabled without approval.

The database integration job **passed** in the initial run linked to commit `be77a0b489f6da4b0882d5a7e7443032453fe45a`, as did the normal Teacher Library validation and Worker Quality Gate. Full PR run: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/46261488550

The independent no-cost verification stack is:
1. GitHub Actions PostgreSQL 17 integration with real feature migrations and synthetic data
2. Node Worker HTTP mock regression suite, including authenticated-role logic and cross-school object keys
3. Real Chromium browser smoke covering mobile teacher UI and A4 PDF creation with synthetic records
4. Wrangler **local** R2 put/get/byte-compare/delete smoke
5. Wrangler production/staging **dry-run** Worker bundles without Cloudflare credentials

**No TinyFish or user payment is required for these jobs.** Remote Cloudflare Worker deployment, real remote R2, and external authenticated login remain separate release gates. They have **not** been performed and must not be claimed as passing.

## Caveats

- PostgreSQL integration tests validate permission and state transitions but **do not** prove live Cloudflare R2, browser, AI-inference, or generated PDF behavior.
- A synthetic scheme record had metadata only. Its test R2 object was not uploaded to the production bucket.
- The created Neon validation branch remains available for staging checks and may incur database storage/compute charges until cleaned up or expired.
- Full OCR for image-only schemes and unattended background AI jobs are outside this feature's current scope.
