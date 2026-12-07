# Edusentia Enterprise Neon Edition: isolated integrated restore target and execution gate
Date: 7 December 2026. Source of truth: Neon Edition repository and current Neon QA only.
No original Supabase artifacts were consulted.

## New isolated QA resource, now provisioned
- Neon project: `damp-bird-25634962` (nonproduction).
- Disposable child branch: `br-sweet-glitter-bego4og5`, name `qa-integrated-restore-final-20261207`.
- Parent: `br-cool-sun-be6i7z3v` (synthetic QA, NOT the live project).
- Recovery database: `edusentia_backup_restore_zip_qa`, freshly cloned from the current `edusentia_tenant_template` using the provisioner login.
- Verified PostgreSQL database owner: `edusentia_provisioner`; execution login: `edusentia_owner`.
- Immutable, single approved pooled host: `ep-super-grass-bejvb072-pooler.c-9.us-east-2.aws.neon.tech`.
- QA-only migration `0093_qa_isolated_atomic_restore_replay` installed. The privileged SQL helper is not executable by `edusentia_worker_runtime`.
- Temporary `CREATE` permission on the QA `public` schema used to install migration 0093 was revoked immediately.
- Verified clean target still has zero auth users, profiles, tenants, students and restore jobs.

## Actual real-Neon recovery execution: accepted
The target executed the current QA-only 54-table atomic replay function with synthetic fixtures, one system administrator and one school settings record. The SQL transaction yielded:
- 54 operational allowlist tables and exactly two synthetic operational records.
- A completed staging restore job.
- `r2_restored=false` and `cutover_authorized=false`.
- A savepoint rollback returning users, profiles, tenants and restore jobs all to **zero**.
- An injected malformed UUID in a late `notifications` source row caused an expected PostgreSQL SQLSTATE `22P02` exception during replay and automatically rolled back ALL earlier table changes and identities. A follow-up read confirmed zero tenants, users, profiles, jobs and notifications.
These real-Neon tests are **not** the same encrypted source archive that was previously verified in remote R2. The source-to-destination matching proof remains outstanding.

## Exactly one protected GitHub Actions setup required
A project owner must configure the following **protected environment secret**, never share it in a chat message or commit:
1. Open GitHub repository > Settings > Environments > `teacher-library-staging` > Environment secrets.
2. Create `QA_RECOVERY_DATABASE_URL` with the pooled PostgreSQL connection URI obtained in the Neon Console by choosing the NEW branch and the recovery database above, using role `edusentia_owner`. URI must start with `postgresql://`, have the pinned host and exact DB, and contain `sslmode=require`. DO NOT use production or the main staging branch connection.
3. Only after the secret is saved, set repository variable `BACKUP_INTEGRATED_RESTORE_QA_APPROVED=true` (while leaving `BACKUP_RECOVERY_QA_ENABLED=true` and `BACKUP_VERIFY_STAGING_PR_ENABLED=true`).
4. Trigger a relevant commit on draft PR #141 (the integrated workflow is scoped to the reviewed recovery code). Inspect `Synthetic same-archive Neon + private R2 recovery rehearsal` > `QA single-source Neon and R2 replay`. Require success, exact original encrypted ZIP SHA provenance, 54 table count, 10 protected source table count, 5/5 QA R2 objects deleted and zero failures.
5. After the single protected test, immediately set `BACKUP_INTEGRATED_RESTORE_QA_APPROVED=false`. Preserve the isolated recovery database for independent review; do not rerun the importer against a populated target. Do not change production.

## Remaining independent release gates
Even if that single-archive job succeeds, do **not** declare general go-live. Independently certify:
- Versioned R2 object routing, compare-and-swap DB/namespace cutover and rollback while preserving original sources.
- Cloudflare Worker measured full-archive CPU, memory and request outcomes, real two-stage scheduler retries, and measured 72-hour multischool capacity.
- An approved privacy/audit retention and authorized ten-table restoration with immutable independent evidence.
- A genuine independently recoverable Nipe backup using explicit owner-authorized access (live tenant ACL previously denied a connected provisioner, and must not be bypassed).
- Owner-signed exact production release, registered/approved schools, Paystack live checkout, webhook settlement/refund protection and post-deployment acceptance.

The production restore feature remains fail-closed. Staging Platform Administration READY and the synthetic R2 and SQL tests are not production recovery certificates.
