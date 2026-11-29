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

## Automated GitHub checks

The Teacher Library validation and Worker Quality Gate workflows passed on the preceding feature changes. Re-run both on the final documentation commit.

## Remaining release gates

1. Validate actual Cloudflare R2 object upload, content signatures, download authorization and tenant isolation through a **non-production Worker preview**.
2. Exercise the school UI on desktop and mobile; verify PDF scheme text extraction, weekly confirmation, timetable-derived periods, PDF layout export, principal review, CSV and archive.
3. Exercise Cloudflare Workers AI only if billing and model usage are authorized, with opt-in behavior verified; AI suggestions are never saved automatically.
4. Apply migrations to the golden tenant template through an authorized provisioning maintenance procedure. PostgreSQL catalog verification found `pg_database.datallowconn=false` and owner `edusentia_provisioner` for `edusentia_tenant_template`; normal connections cannot run the installer on it. Alternatively, guarantee all three migrations execute during post-provisioning initialization of each new tenant database, with read-back verification.
5. Verify a restore-tested backup and precise school-by-school rollout sequence.
6. Merge draft PR and deploy Worker/Pages only after staging QA and explicit production target approval.

## Caveats

- PostgreSQL integration tests validate permission and state transitions but **do not** prove live Cloudflare R2, browser, AI-inference, or generated PDF behavior.
- A synthetic scheme record had metadata only. Its test R2 object was not uploaded to the production bucket.
- The created Neon validation branch remains available for staging checks and may incur database storage/compute charges until cleaned up or expired.
- Full OCR for image-only schemes and unattended background AI jobs are outside this feature's current scope.
