# Edusentia Enterprise Neon Edition: rollback-safe disaster recovery release design

**Date:** 2026-12-06  
**Status:** DESIGN / QA-ONLY PR #141, **PRODUCTION RELEASE NOT AUTHORIZED**  
**Related:** [Restore risk #142](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/142), [Backup CPU/R2 remedy #141](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/141), applicant security #130/#138/#139, commercial gate #123.

## 1. Baseline and source parity

The preserved Edusentia Supabase reference archive (Library: `Edusentia-Enterprise/Core Reference/Supabase/Edusentia-Enterprise-supabase repository.zip`) includes `release/r40-v9/tenant/migrations/backup_restore_security_and_audit_hardening_v1.sql` and `release/r40-v9/tenant/edge-functions/backup-download-gateway/index.ts`. This is a read-only business-rule/audit reference, **not** a transferable Neon/Cloudflare restore implementation. Its restore status/actor audit and encrypted-download protections should be preserved.

Cloudflare Workers Paid improves CPU entitlement but retains **128 MB isolate memory**: https://developers.cloudflare.com/workers/platform/limits/ . The existing `worker/src/restore-service.ts` uses a whole-R2-ZIP `arrayBuffer()`, JSZip decompression, a full JSON snapshot and in-place, multi-request table/R2 mutations. A full-school restore under those conditions is not rollback-safe. Do not enable it by simply increasing CPU or changing a feature flag.

## 2. Immediate fail-closed safety patch

PR #141 adds `CERTIFIED_ISOLATED_RESTORE_ENGINE=false` and rejects the existing `prepareRestore`, `executeRestore` and signed `/api/restore/transfer` paths before upload authorization, full-ZIP buffering or destructive mutation. The Backup & Restore interface disables the restore chooser and explains why. **Create backup, encrypted backup download and backup verification remain separate.** The restore routes must not be exposed as available until the replacement engine is certified. Regression test: `tests/restore-unsafe-execution-guard.test.mjs`.

This patch is on a **draft GitHub branch only**. The currently deployed production Worker is unchanged. The code still contains the retired implementation as an unreachable reference; remove it after replacing the workflow and updating the full-restore UI.

## 3. QA-only atomic PostgreSQL primitive

`database/proposed/0093_qa_isolated_atomic_restore_replay.sql` is **not** listed in any production migration installer or tenant template. It creates `public.qa_restore_atomic_replay` that:
- requires a verified, MFA-qualified System Administrator restore context;
- permits execution only in a separately provisioned database named `edusentia_backup_restore_*`, owned by the certified provisioner;
- checks all **54** restoration tables and expected per-table row counts *before* clearing any data;
- invokes existing clear/apply/complete SQL operations **within one PostgreSQL function call/transaction**, so any exception rolls back the full database replay;
- deliberately does **not** grant execution to the Cloudflare Worker runtime, restore R2 objects or authorize tenant cutover.

**Observed QA evidence** on disposable Neon project `damp-bird-25634962`, branch `br-wandering-waterfall-be97d8zz`:
- Fresh target database `edusentia_backup_restore_atomic_qa` created from certified locked synthetic template; source `edusentia_qa_000001`, one example.test user, zero students.
- Temporary CREATE grant to `edusentia_owner` was applied only on the isolated target to install the QA helper and then **revoked**. Verified schema CREATE privilege false afterward, migration 0093 present only in target, and Worker runtime EXECUTE false.
- Deliberate duplicate class identity (SQLSTATE `23505`) after restore preparation triggered **full rollback**; previously existing target QA school settings/profile remained and the restore job remained `validating`.
- Corrected replay finished in the same target: **54 tables, 15 synthetic records, one completed job**. Independent source-versus-target row comparison matched all data other than the administrative profile's auto-updated `updated_at` timestamp.
- This proves **atomic SQL replay only**. No real R2 restoration, encrypted ZIP execution, or production data processing was performed by this helper.

## 4. Required actual production-safe recovery engine

The final orchestrator should run outside a 128 MB Worker isolate, or use a formally proven bounded-memory streaming/lease architecture. This design is not yet implemented:

1. **Authenticate and approve:** System Administrator MFA AAL2; licensing and tenant ownership checks; explicit school identity; second-person release/restore approval for live cutover.
2. **Stage immutable encrypted source:** Keep the original ZIP/offsite copy and key provenance; use versioned, encrypted, access-controlled recovery storage; verify backup manifest, database SHA-256, 54-table inventories, auth identity count and every R2 object checksum.
3. **Restore into a new database:** Provision a fresh isolated Neon database from the certified template; replay metadata, identity and all approved tables in **one atomic SQL transaction**, then run integrity/permission/academic checks before routing traffic.
4. **Stage protected objects separately:** Restore R2 objects into an immutable candidate namespace, e.g., `tenants/<tenant-id>/restore-candidates/<job-id>/<bucket>/<path>`. Verify checksum, size, ACL and full inventory **without replacing current school R2 keys**.
5. **Add versioned object routing:** The current Worker derives live keys from `tenants/<tenant-id>/<bucket>/<path>` in multiple modules. Before cutover, introduce and test a **single authoritative tenant object-namespace mapping**; otherwise a Neon-only database switch would still expose stale/partially replaced R2 files.
6. **Quiesce and cut over:** Maintenance mode with bounded writes and session invalidation, verify both candidate targets, then atomically switch the **master tenant database mapping plus active object namespace pointer** in one protected, audited PostgreSQL transaction. Keep old database and R2 namespace intact until retention expiry.
7. **Rollback:** On any failure or smoke-test regression, atomically restore both pointers to the intact prior database/object namespace; do not delete candidate or source while recovery is under investigation. Retry, idempotency and clean-up jobs must use leases and exact tenant/job identities.
8. **Verify:** Test school login/MFA, academics, reports, finance, attachments, certificate verification, isolation, and storage with representative synthetic users on desktop/mobile before release certification.

## 5. Mandatory acceptance matrix

| Acceptance | Current evidence | Production decision |
|---|---|---|
| Cloudflare account Workers Paid | Owner dashboard verified | Passed for plan |
| Real staging R2 transport 167,369,898 bytes / 93 objects | GitHub runs #47686390079, #47686390027, #47689897993, all with cleanup | Passed for R2 transport only |
| Protected staging Worker deploy, 30 s CPU, R2 binding, auth/CORS | GitHub run #47689897993 | Passed for staging configuration |
| QA isolated 54-table atomic replay and unique violation rollback | Disposable Neon QA branch | Passed for database primitive only |
| Real application Worker decrypt/verification CPU and memory on synthetic full backup | No real workload telemetry | **Open** |
| Complete encrypted backup ZIP + private R2 rebuild and audited candidate cutover | No end-to-end test | **Open** |
| Failure injection: after DB import, object #1/93, cutover, rollback | Not implemented | **Open** |
| Representative multi-school 72-hour backup freshness | 5-minute one-tenant rotation is pilot-only | **Open** |
| Independently verified fresh Nipe encrypted/offsite recovery point | Live `backup_exports` read denied to connector; require authorized UI/auditor evidence | **Open** |
| Protected release approval, rollback owner and production monitoring | Not issued | **Open** |

**Release: NO-GO** while any open row remains. Do not merge draft PR #141, install migrations 0092/0093 on production, activate the asynchronous backup feature, rotate production secrets, or enable Paystack Live/public registration as a shortcut.

## 6. Immediate next execution sequence

1. Finish CI on current PR #141; keep staging R2 retests opt-in to limit costs.
2. Create protected **recovery-runner** staging workflow with an explicit *fresh* QA Neon recovery connection and dedicated R2 candidate namespace, never production secrets; do not re-use active QA or Nipe credentials for candidate imports.
3. Implement versioned R2 routing and an isolated restore orchestrator with idempotent checkpointing, validation and full rollback.
4. Execute 167 MB / 93-object encrypted ZIP staging test, including Worker memory/CPU telemetry and injected failures.
5. Obtain Nipe's authorized Backup & Restore dashboard evidence of the latest completed encrypted backup, independent verification/offsite copy and a separate recovery drill. Do not bypass production role grants.
6. Review commercial onboarding blockers separately (applicant email, registration, Ghana privacy, payments), then obtain a distinct owner-approved, commit-specific production release with rollback plan and monitor the first safe canary.

**Change isolation:** No proposed migration or runtime fail-closed patch has been promoted to production. The test databases, source payload and QA credentials are isolated synthetic resources.

## 7. QA bounded-memory encrypted-archive recovery stage (added 2026-12-06)

On draft PR #141, **`scripts/qa_recovery_archive.py`** now validates an authentic Edusentia NISB2/AES-256-GCM ZIP envelope outside the Worker. This is an explicitly synthetic-only, separate-process recovery candidate verifier, not a deployed endpoint. It:

- Reads ZIP entries in chunks; rejects traversal, duplicate names, symlinks, ZIP-level encryption, unsupported compression, excessive archive/manifest/database expansion and untracked entries.
- Authenticates the manifest/database and every encrypted storage object, cross-checking AES-GCM tags, SHA-256 checksums, byte sizes, backup identity, school code and every bucket count.
- Enforces a *complete 64-table source inventory* (54 operational tables plus ten protected retention/privacy/security/audit tables), while leaving actual database import and audit reconciliation unimplemented. The JSON snapshot is staged as `QA_DATABASE.json` solely inside a synthetic candidate directory.
- Requires a QA-prefixed school code, `example.test`/`example.invalid` user identities and zero students. It never accepts production Neon credentials or routes to a live tenant. It does not publish decrypted QA contents to GitHub artifacts.
- Writes 93 verified decrypted synthetic objects into an immutable, newly created local candidate namespace. An interruption, corrupted ciphertext, wrong key or unsafe ZIP deletes the candidate directory rather than partially replacing any active object.

**Local and GitHub evidence:** seven local unit tests passed, including the full 167,369,898-byte / 93-object case and injected interruption after 17 objects. GitHub Actions `qa-recovery-archive.yml` ran the same pinned dependency suite successfully (run #47698083806). Later source changes expanded inventory validation to all 64 exported tables; CI for this revision must be checked independently.

**Dedicated R2 candidate stage:** `scripts/qa_recovery_candidate_r2.mjs` stages only the previously verified synthetic candidate objects under unique `qa/recovery-candidates/<GitHub-run>-<attempt>-<uuid>/...` keys in **`edusentia-teacher-library-staging`**. It independently PUTs/GETs each object, confirms size and SHA-256, and DELETEs every attempted object in a `finally` block. The plaintext candidate's `QA_DATABASE.json` and `QA_RECOVERY_EVIDENCE.json` metadata are *never* uploaded. This protected workflow is **opt-in and not yet executed**. It requires BOTH repo Actions variables `BACKUP_VERIFY_STAGING_PR_ENABLED=true` and `BACKUP_RECOVERY_QA_ENABLED=true` and the protected `teacher-library-staging` environment. The second variable intentionally separates this new billable R2 workload from earlier tests; do not remove the opt-in. If enabled, verify cleanup in the full GitHub logs and reset the variable to false afterward.

**Production scope warning:** This is a synthetic ZIP-to-local-candidate protocol, plus a separately configured possible R2 candidate transfer. It has not yet been wired to `qa_restore_atomic_replay` in Neon or to an audited atomic database/R2 namespace cutover. Worker-side CPU/memory evidence and independent end-to-end restoration of an actual archive remain outstanding.

## 8. 72-hour capacity and 64-table recovery completeness

Read-only production Neon **master registry** showed **one** active and isolated-ready school on 2026-12-06; the school tenant data was not queried. The current five-minute Cron and `dispatchBackupVerificationJobs` explicitly process **one tenant verification stage per invocation**. A full **93-object** backup requires at least **96** stages (manifest, database, 93 objects, finalize). Thus even with 100% successful, nonidle runs, completion requires a theoretical **8 hours × number of active schools** if processing is evenly distributed. At **9 schools** this reaches 72 hours with no buffer; at **10 schools** it requires at least **80 hours**. Real idle rotations, retries, backups arriving during processing and CPU/memory failures make outcomes worse. The script `scripts/backup-verification-capacity.mjs` and its CI test report this bound; they do not certify a 72-hour SLA. No multi-school rollout may be declared ready without a durable work-aware scheduler and representative load.

A static source comparison confirmed that backup export serializes **64 tables**, while the legacy restore replay allowlist contains **54**. The ten missing from the operational replay are `data_retention_policies`, `privacy_requests`, `security_events`, `security_verification_runs`, `recovery_test_runs`, `audit_log`, `audit_log_archives`, `audit_log_archive_entries`, `client_error_events`, `system_maintenance_log`. They are retained and validated in the isolated full ZIP candidate, but have **not** been legally or operationally restored. See [Issue #143](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/143) for controlled privacy/retention and immutable evidence archival requirements; never blindly append or overwrite security logs in a live tenant.

**Official production release decision remains NO-GO.** No Nipe production Worker/R2/database, active QA tenant or original Supabase reference was altered by these candidate verification changes.

## 9. QA-only atomic shadow pointer, denial tests and fresh Neon archive target

**Added:** `database/proposed/0094_qa_shadow_recovery_cutover.sql`. This is a **disposable-QA-only** shadow ledger under `platform.qa_recovery_shadow_*`, NOT an update to `platform.tenant_control` and NOT a working production routing layer. It keeps DB and object-namespace pointers in the same PostgreSQL row, uses expected-generation comparison and row locking, requires matching fresh synthetic evidence, and records every simulated switch/rollback in an append-only audit table. It cannot grant the Cloudflare Worker runtime execute authority. There are **no edits to real R2 bindings** or the tenant registry.

Applied **only** to disposable Neon QA branch `br-wandering-waterfall-be97d8zz` / master database `edusentia`. Real tests passed: switch generation 0→1, stale replay rejection, registry unchanged, rollback 1→2 restoring both synthetic pointers, repeated rollback denial, bad R2 attestation denial and invalid namespace rejection. Read-only checks confirmed the shadow tables/functions are **absent from the active QA parent and production master**. The successful independent disposable PostgreSQL 17 CI [QA shadow pointer run #47700254136](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47700254136) includes stale generation, bad evidence, intact registry and rollback checks. The shadow proof uses *fabricated QA attestation* and does **not** establish a real R2 object namespace or live cutover.

**New fresh QA target:** Created `edusentia_backup_restore_zip_qa` on the same disposable Neon QA branch from the certified locked tenant template, with zero users/profiles/tenant rows. Installed QA-only migration 0093 into that target; verified the temporary schema grant was revoked and the Worker runtime has no EXECUTE on `qa_restore_atomic_replay`. Neither production nor the active QA parent was touched.

**Guarded importer (not yet executed against Neon):** `scripts/qa_recovery_neon_import.py` accepts a locally verified NISB2 QA candidate plus one separately supplied synthetic platform tenant bootstrap row, checks the recovered database SHA-256 and **64-table** inventory, pins the URL to the exact disposable QA branch host + `edusentia_owner` role + fresh target + TLS, and is designed to insert one `example.test` QA user and replay **54 operational tables in a single transaction** before independently comparing the recovered rows. It explicitly does not restore or overwrite the ten privacy/audit tables and does not route any school traffic. The actual synthetic platform tenant identifier is `QA_EDUSENTIA_BILLING`, distinct from the schema-valid synthetic school-settings code `SCH-000000` (required pattern `^[A-Z]{3}-[0-9]{6}# Edusentia Enterprise Neon Edition: rollback-safe disaster recovery release design

**Date:** 2026-12-06  
**Status:** DESIGN / QA-ONLY PR #141, **PRODUCTION RELEASE NOT AUTHORIZED**  
**Related:** [Restore risk #142](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/142), [Backup CPU/R2 remedy #141](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/141), applicant security #130/#138/#139, commercial gate #123.

## 1. Baseline and source parity

The preserved Edusentia Supabase reference archive (Library: `Edusentia-Enterprise/Core Reference/Supabase/Edusentia-Enterprise-supabase repository.zip`) includes `release/r40-v9/tenant/migrations/backup_restore_security_and_audit_hardening_v1.sql` and `release/r40-v9/tenant/edge-functions/backup-download-gateway/index.ts`. This is a read-only business-rule/audit reference, **not** a transferable Neon/Cloudflare restore implementation. Its restore status/actor audit and encrypted-download protections should be preserved.

Cloudflare Workers Paid improves CPU entitlement but retains **128 MB isolate memory**: https://developers.cloudflare.com/workers/platform/limits/ . The existing `worker/src/restore-service.ts` uses a whole-R2-ZIP `arrayBuffer()`, JSZip decompression, a full JSON snapshot and in-place, multi-request table/R2 mutations. A full-school restore under those conditions is not rollback-safe. Do not enable it by simply increasing CPU or changing a feature flag.

## 2. Immediate fail-closed safety patch

PR #141 adds `CERTIFIED_ISOLATED_RESTORE_ENGINE=false` and rejects the existing `prepareRestore`, `executeRestore` and signed `/api/restore/transfer` paths before upload authorization, full-ZIP buffering or destructive mutation. The Backup & Restore interface disables the restore chooser and explains why. **Create backup, encrypted backup download and backup verification remain separate.** The restore routes must not be exposed as available until the replacement engine is certified. Regression test: `tests/restore-unsafe-execution-guard.test.mjs`.

This patch is on a **draft GitHub branch only**. The currently deployed production Worker is unchanged. The code still contains the retired implementation as an unreachable reference; remove it after replacing the workflow and updating the full-restore UI.

## 3. QA-only atomic PostgreSQL primitive

`database/proposed/0093_qa_isolated_atomic_restore_replay.sql` is **not** listed in any production migration installer or tenant template. It creates `public.qa_restore_atomic_replay` that:
- requires a verified, MFA-qualified System Administrator restore context;
- permits execution only in a separately provisioned database named `edusentia_backup_restore_*`, owned by the certified provisioner;
- checks all **54** restoration tables and expected per-table row counts *before* clearing any data;
- invokes existing clear/apply/complete SQL operations **within one PostgreSQL function call/transaction**, so any exception rolls back the full database replay;
- deliberately does **not** grant execution to the Cloudflare Worker runtime, restore R2 objects or authorize tenant cutover.

**Observed QA evidence** on disposable Neon project `damp-bird-25634962`, branch `br-wandering-waterfall-be97d8zz`:
- Fresh target database `edusentia_backup_restore_atomic_qa` created from certified locked synthetic template; source `edusentia_qa_000001`, one example.test user, zero students.
- Temporary CREATE grant to `edusentia_owner` was applied only on the isolated target to install the QA helper and then **revoked**. Verified schema CREATE privilege false afterward, migration 0093 present only in target, and Worker runtime EXECUTE false.
- Deliberate duplicate class identity (SQLSTATE `23505`) after restore preparation triggered **full rollback**; previously existing target QA school settings/profile remained and the restore job remained `validating`.
- Corrected replay finished in the same target: **54 tables, 15 synthetic records, one completed job**. Independent source-versus-target row comparison matched all data other than the administrative profile's auto-updated `updated_at` timestamp.
- This proves **atomic SQL replay only**. No real R2 restoration, encrypted ZIP execution, or production data processing was performed by this helper.

## 4. Required actual production-safe recovery engine

The final orchestrator should run outside a 128 MB Worker isolate, or use a formally proven bounded-memory streaming/lease architecture. This design is not yet implemented:

1. **Authenticate and approve:** System Administrator MFA AAL2; licensing and tenant ownership checks; explicit school identity; second-person release/restore approval for live cutover.
2. **Stage immutable encrypted source:** Keep the original ZIP/offsite copy and key provenance; use versioned, encrypted, access-controlled recovery storage; verify backup manifest, database SHA-256, 54-table inventories, auth identity count and every R2 object checksum.
3. **Restore into a new database:** Provision a fresh isolated Neon database from the certified template; replay metadata, identity and all approved tables in **one atomic SQL transaction**, then run integrity/permission/academic checks before routing traffic.
4. **Stage protected objects separately:** Restore R2 objects into an immutable candidate namespace, e.g., `tenants/<tenant-id>/restore-candidates/<job-id>/<bucket>/<path>`. Verify checksum, size, ACL and full inventory **without replacing current school R2 keys**.
5. **Add versioned object routing:** The current Worker derives live keys from `tenants/<tenant-id>/<bucket>/<path>` in multiple modules. Before cutover, introduce and test a **single authoritative tenant object-namespace mapping**; otherwise a Neon-only database switch would still expose stale/partially replaced R2 files.
6. **Quiesce and cut over:** Maintenance mode with bounded writes and session invalidation, verify both candidate targets, then atomically switch the **master tenant database mapping plus active object namespace pointer** in one protected, audited PostgreSQL transaction. Keep old database and R2 namespace intact until retention expiry.
7. **Rollback:** On any failure or smoke-test regression, atomically restore both pointers to the intact prior database/object namespace; do not delete candidate or source while recovery is under investigation. Retry, idempotency and clean-up jobs must use leases and exact tenant/job identities.
8. **Verify:** Test school login/MFA, academics, reports, finance, attachments, certificate verification, isolation, and storage with representative synthetic users on desktop/mobile before release certification.

## 5. Mandatory acceptance matrix

| Acceptance | Current evidence | Production decision |
|---|---|---|
| Cloudflare account Workers Paid | Owner dashboard verified | Passed for plan |
| Real staging R2 transport 167,369,898 bytes / 93 objects | GitHub runs #47686390079, #47686390027, #47689897993, all with cleanup | Passed for R2 transport only |
| Protected staging Worker deploy, 30 s CPU, R2 binding, auth/CORS | GitHub run #47689897993 | Passed for staging configuration |
| QA isolated 54-table atomic replay and unique violation rollback | Disposable Neon QA branch | Passed for database primitive only |
| Real application Worker decrypt/verification CPU and memory on synthetic full backup | No real workload telemetry | **Open** |
| Complete encrypted backup ZIP + private R2 rebuild and audited candidate cutover | No end-to-end test | **Open** |
| Failure injection: after DB import, object #1/93, cutover, rollback | Not implemented | **Open** |
| Representative multi-school 72-hour backup freshness | 5-minute one-tenant rotation is pilot-only | **Open** |
| Independently verified fresh Nipe encrypted/offsite recovery point | Live `backup_exports` read denied to connector; require authorized UI/auditor evidence | **Open** |
| Protected release approval, rollback owner and production monitoring | Not issued | **Open** |

**Release: NO-GO** while any open row remains. Do not merge draft PR #141, install migrations 0092/0093 on production, activate the asynchronous backup feature, rotate production secrets, or enable Paystack Live/public registration as a shortcut.

## 6. Immediate next execution sequence

1. Finish CI on current PR #141; keep staging R2 retests opt-in to limit costs.
2. Create protected **recovery-runner** staging workflow with an explicit *fresh* QA Neon recovery connection and dedicated R2 candidate namespace, never production secrets; do not re-use active QA or Nipe credentials for candidate imports.
3. Implement versioned R2 routing and an isolated restore orchestrator with idempotent checkpointing, validation and full rollback.
4. Execute 167 MB / 93-object encrypted ZIP staging test, including Worker memory/CPU telemetry and injected failures.
5. Obtain Nipe's authorized Backup & Restore dashboard evidence of the latest completed encrypted backup, independent verification/offsite copy and a separate recovery drill. Do not bypass production role grants.
6. Review commercial onboarding blockers separately (applicant email, registration, Ghana privacy, payments), then obtain a distinct owner-approved, commit-specific production release with rollback plan and monitor the first safe canary.

**Change isolation:** No proposed migration or runtime fail-closed patch has been promoted to production. The test databases, source payload and QA credentials are isolated synthetic resources.

## 7. QA bounded-memory encrypted-archive recovery stage (added 2026-12-06)

On draft PR #141, **`scripts/qa_recovery_archive.py`** now validates an authentic Edusentia NISB2/AES-256-GCM ZIP envelope outside the Worker. This is an explicitly synthetic-only, separate-process recovery candidate verifier, not a deployed endpoint. It:

- Reads ZIP entries in chunks; rejects traversal, duplicate names, symlinks, ZIP-level encryption, unsupported compression, excessive archive/manifest/database expansion and untracked entries.
- Authenticates the manifest/database and every encrypted storage object, cross-checking AES-GCM tags, SHA-256 checksums, byte sizes, backup identity, school code and every bucket count.
- Enforces a *complete 64-table source inventory* (54 operational tables plus ten protected retention/privacy/security/audit tables), while leaving actual database import and audit reconciliation unimplemented. The JSON snapshot is staged as `QA_DATABASE.json` solely inside a synthetic candidate directory.
- Requires a QA-prefixed school code, `example.test`/`example.invalid` user identities and zero students. It never accepts production Neon credentials or routes to a live tenant. It does not publish decrypted QA contents to GitHub artifacts.
- Writes 93 verified decrypted synthetic objects into an immutable, newly created local candidate namespace. An interruption, corrupted ciphertext, wrong key or unsafe ZIP deletes the candidate directory rather than partially replacing any active object.

**Local and GitHub evidence:** seven local unit tests passed, including the full 167,369,898-byte / 93-object case and injected interruption after 17 objects. GitHub Actions `qa-recovery-archive.yml` ran the same pinned dependency suite successfully (run #47698083806). Later source changes expanded inventory validation to all 64 exported tables; CI for this revision must be checked independently.

**Dedicated R2 candidate stage:** `scripts/qa_recovery_candidate_r2.mjs` stages only the previously verified synthetic candidate objects under unique `qa/recovery-candidates/<GitHub-run>-<attempt>-<uuid>/...` keys in **`edusentia-teacher-library-staging`**. It independently PUTs/GETs each object, confirms size and SHA-256, and DELETEs every attempted object in a `finally` block. The plaintext candidate's `QA_DATABASE.json` and `QA_RECOVERY_EVIDENCE.json` metadata are *never* uploaded. This protected workflow is **opt-in and not yet executed**. It requires BOTH repo Actions variables `BACKUP_VERIFY_STAGING_PR_ENABLED=true` and `BACKUP_RECOVERY_QA_ENABLED=true` and the protected `teacher-library-staging` environment. The second variable intentionally separates this new billable R2 workload from earlier tests; do not remove the opt-in. If enabled, verify cleanup in the full GitHub logs and reset the variable to false afterward.

**Production scope warning:** This is a synthetic ZIP-to-local-candidate protocol, plus a separately configured possible R2 candidate transfer. It has not yet been wired to `qa_restore_atomic_replay` in Neon or to an audited atomic database/R2 namespace cutover. Worker-side CPU/memory evidence and independent end-to-end restoration of an actual archive remain outstanding.

## 8. 72-hour capacity and 64-table recovery completeness

Read-only production Neon **master registry** showed **one** active and isolated-ready school on 2026-12-06; the school tenant data was not queried. The current five-minute Cron and `dispatchBackupVerificationJobs` explicitly process **one tenant verification stage per invocation**. A full **93-object** backup requires at least **96** stages (manifest, database, 93 objects, finalize). Thus even with 100% successful, nonidle runs, completion requires a theoretical **8 hours × number of active schools** if processing is evenly distributed. At **9 schools** this reaches 72 hours with no buffer; at **10 schools** it requires at least **80 hours**. Real idle rotations, retries, backups arriving during processing and CPU/memory failures make outcomes worse. The script `scripts/backup-verification-capacity.mjs` and its CI test report this bound; they do not certify a 72-hour SLA. No multi-school rollout may be declared ready without a durable work-aware scheduler and representative load.

A static source comparison confirmed that backup export serializes **64 tables**, while the legacy restore replay allowlist contains **54**. The ten missing from the operational replay are `data_retention_policies`, `privacy_requests`, `security_events`, `security_verification_runs`, `recovery_test_runs`, `audit_log`, `audit_log_archives`, `audit_log_archive_entries`, `client_error_events`, `system_maintenance_log`. They are retained and validated in the isolated full ZIP candidate, but have **not** been legally or operationally restored. See [Issue #143](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/143) for controlled privacy/retention and immutable evidence archival requirements; never blindly append or overwrite security logs in a live tenant.

**Official production release decision remains NO-GO.** No Nipe production Worker/R2/database, active QA tenant or original Supabase reference was altered by these candidate verification changes.

## 9. QA-only atomic shadow pointer, denial tests and fresh Neon archive target

**Added:** `database/proposed/0094_qa_shadow_recovery_cutover.sql`. This is a **disposable-QA-only** shadow ledger under `platform.qa_recovery_shadow_*`, NOT an update to `platform.tenant_control` and NOT a working production routing layer. It keeps DB and object-namespace pointers in the same PostgreSQL row, uses expected-generation comparison and row locking, requires matching fresh synthetic evidence, and records every simulated switch/rollback in an append-only audit table. It cannot grant the Cloudflare Worker runtime execute authority. There are **no edits to real R2 bindings** or the tenant registry.

Applied **only** to disposable Neon QA branch `br-wandering-waterfall-be97d8zz` / master database `edusentia`. Real tests passed: switch generation 0→1, stale replay rejection, registry unchanged, rollback 1→2 restoring both synthetic pointers, repeated rollback denial, bad R2 attestation denial and invalid namespace rejection. Read-only checks confirmed the shadow tables/functions are **absent from the active QA parent and production master**. The successful independent disposable PostgreSQL 17 CI [QA shadow pointer run #47700254136](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47700254136) includes stale generation, bad evidence, intact registry and rollback checks. The shadow proof uses *fabricated QA attestation* and does **not** establish a real R2 object namespace or live cutover.

**New fresh QA target:** Created `edusentia_backup_restore_zip_qa` on the same disposable Neon QA branch from the certified locked tenant template, with zero users/profiles/tenant rows. Installed QA-only migration 0093 into that target; verified the temporary schema grant was revoked and the Worker runtime has no EXECUTE on `qa_restore_atomic_replay`. Neither production nor the active QA parent was touched.

**Guarded importer (not yet executed against Neon):** `scripts/qa_recovery_neon_import.py` accepts a locally verified NISB2 QA candidate plus one separately supplied synthetic platform tenant bootstrap row, checks the recovered database SHA-256 and **64-table** inventory, pins the URL to the exact disposable QA branch host + `edusentia_owner` role + fresh target + TLS, and is designed to insert one `example.test` QA user and replay **54 operational tables in a single transaction** before independently comparing the recovered rows. It explicitly does not restore or overwrite the ten privacy/audit tables and does not route any school traffic. ). The QA ZIP deliberately requires a school name beginning `QA `, an `example.test` or `example.invalid` identity, and zero students. The old `QA_000001` school code was invalid and has been removed from the QA fixture/importer. The importer's full protected ZIP-to-Neon execution is not yet demonstrated; do not equate the separate 54-table relational replay with the full encrypted restore. The offline contract tests were added to `qa-recovery-archive.yml` and passed in [run #47700759092](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47700759092).

**Next protected integration gates:** (1) obtain a synthetic source fixture that satisfies the 64-table schema and distinct tenant/bootstrap identity without changing an active school; (2) run the recovered ZIP to disposable Neon importer using a protected, *fresh* QA-only connection credential, with deliberate integrity/rollback tests; (3) run the 167MB recovered R2 candidate PUT/GET/checksum/DELETE job behind `BACKUP_RECOVERY_QA_ENABLED=true` and existing staging opt-in; (4) prove both candidates use the **same authenticated backup manifest** before ever attempting an audited, atomic production mapping switch; (5) separately redesign the actual Worker object namespace routing and capture real Worker CPU/memory, then verify a current Nipe offsite restore and 72-hour multi-school throughput. GitHub connector has no supported repository-variable administrator action, so owner must set the extra opt-in in GitHub Settings if that protected R2 workflow is to run.

**Official decision remains NO-GO.** Continue to preserve existing Nipe production Worker/Neon/R2 and leave public registration/Paystack Live disabled.

## 10. Corrected schema-valid QA school identity and atomic replay evidence

A further real Neon QA compatibility test revealed that `public.school_settings.tenant_code` has a hard `school_settings_tenant_code_chk` constraint requiring `^[A-Z]{3}-[0-9]{6}$`. The original `QA_000001` archive test code violated it (SQLSTATE `23514`), and the single-function transaction rolled back *all* changes to the fresh `edusentia_backup_restore_zip_qa` target. A read-back confirmed zero inserted users, profiles, tenants or restore jobs after the failure.

Updated `scripts/qa_recovery_archive.py`, `scripts/qa_recovery_neon_import.py`, `scripts/qa_recovery_candidate_r2.mjs`, both Python fixture suites and the JavaScript ZIP fixture to require **`SCH-000000` plus a `QA `-prefixed school name**, zero students, and example-domain auth. The protected synthetic platform tenant code remains **`QA_EDUSENTIA_BILLING`** and is independently validated. A new JS regression test `tests/qa-recovery-school-code-contract.test.mjs` protects this contract against regression.

A corrected **schema-shaped synthetic relational replay** (not a ZIP import) then succeeded on the disposable QA target. It inserted one example-domain auth identity and one synthetic app tenant, replayed all 54 operational public tables and 15 rows atomically, and completed a restore job with school code `SCH-000000`. A *separate* cross-database read-only comparison confirmed all 54 tables matched the synthetic donor after allowing only the deliberate `school_settings.school_name` QA normalization and the existing `profiles.updated_at` update trigger. This is stronger SQL/schema compatibility evidence but **not** proof that the exact sealed archive was independently unpacked and ingested by the Neon importer, nor proof of candidate R2 persistence, dual-pointer live routing, Worker memory performance or offsite disaster recovery.

**Production safety unchanged:** this target and the shadow-pointer tables exist only on disposable QA branch `br-wandering-waterfall-be97d8zz`. The active QA parent, Nipe production tenant, production master mapping and live R2 namespace were not changed. Do not merge/activate restore until the still-open encrypted ZIP-to-Neon + R2 + actual-Worker + recovery-point gates pass.

## 11. Deterministic authenticated ZIP snapshot to separate Neon QA reconstruction (2026-12-06)

The QA archive generator now uses a deterministic 64-table source inventory and a **complete schema-valid synthetic fixture** (`tests/fixtures/qa_restore_full_schema.json` and `tests/fixtures/qa_recovery_platform_bootstrap.json`). The fixture includes every writable school-settings and administrator-profile field required by the actual PostgreSQL restore bridge. The importer inserts only validated synthetic bootstrap columns into `app.tenants` and `authn.users`, permitting the certified database to populate required defaults, then explicitly verifies the MFA-qualified synthetic administrator. It will still refuse a nonpristine QA target, wrong branch host, wrong role, non-TLS connection, students or real user identities.

The GitHub [167 MB authenticated archive test #47706711486](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47706711486) reported **decrypted `QA_DATABASE.json` SHA-256** `0b7762b4994ce5c894ab9746ebb53742031ec158fabbea8802243e8faafee852`. The same synthetic database JSON was independently reconstructed from the audited fixture and 64-table inventory, and **Neon `pgcrypto.digest(convert_to(...,'UTF8'),'sha256')` returned the exact same hash**.

Created a brand-new `edusentia_backup_restore_archive_qa` database from the certified locked template on disposable branch `br-wandering-waterfall-be97d8zz`, installed QA migration 0093 only into this DB and revoked temporary schema CREATE privileges. The Cloudflare Worker runtime has no EXECUTE permission on the isolated atomic helper. In one real PostgreSQL transaction, the SHA-checked synthetic source created one example-domain authentication identity, one QA tenant, the MFA-qualified system administrator and a completed **54/54-table atomic replay** (two operational records, zero students). The function rejects any partial counter or bad identity. Independent read-only postrestore comparison showed **all 29 school-settings fields match** and **9 of 10 administrator fields match**; the tenth, `profiles.updated_at`, was legitimately refreshed by the database trigger. All 54 table counts and restore completion status were verified.

**Precise acceptance boundary:** This confirms integrity-linked *decrypted synthetic snapshot → isolated Neon SQL replay*. The SHA proves byte-for-byte identity with the *database portion* of the synthetic authenticated ZIP used in that GitHub test. However, the import used the independently reconstructed JSON through the Neon connector, **not direct execution of the Python ZIP importer against Neon**. The earlier real recovered-object R2 transfer #47703840489 used a **different, older fixture ZIP**, so it is not a same-archive, dual-service disaster recovery acceptance. The actual application Worker cryptography and memory were not exercised in Neon. Do not claim full end-to-end backup restoration or authorize production cutover on this evidence alone.

## 12. Strictly staging-only two-tenant scheduler capacity experiment

`worker/src/backup-service.ts` now accepts a **maximum two-school batch** for a protected future staging-only Cron load experiment, and **only** when `APP_ORIGIN` is exactly `https://edusentia-library-staging.pages.dev` and `BACKUP_VERIFY_STAGE_BATCH_STAGING=2`. Production configuration contains no batch flag and retains **one** stage per five-minute Cron. The test rotates a contiguous two-school window across the entire active roster, visiting every school, including positions after 100, with no duplicate school within an invocation. Each stage is sequential to limit peak memory. Staging Cron triggers are still **empty**, and `BACKUP_ASYNC_VERIFY_ENABLED` remains **disabled** in both environments, so no live workloads are started.

The optimistic capacity model reports 10 schools' 93-object jobs would require **80 hours** with one stage per tick, versus **40 hours** with two per tick, before failures, idle periods, retried jobs or competing backup creation. At 18 schools, two stages reach 72 hours with zero headroom. **Neither figure is a verified SLA.** Real Cloudflare CPU and 128 MB *isolate-wide* memory usage and representative multi-school queue workloads must pass before any production throughput increase or commercial school onboarding claim. Cloudflare officially documents the 128 MB isolate limit and the separate scheduled-Worker CPU/wall-time constraints: https://developers.cloudflare.com/workers/platform/limits/ .

## 13. Explicit production NO-GO gate and cost control

The operator-readable evidence manifest `docs/BACKUP_RECOVERY_ACCEPTANCE_2026-12-06.json`, `scripts/backup-release-readiness.mjs` and tests `tests/backup-release-readiness.test.mjs` declare **14 independent checks** and refuse to return a release-ready state with any unresolved required proof. This is an **advisory CI/readiness policy**, not a cryptographically signed release authority or a substitute for protected production deployment approval. It checks staging/production flags, the disabled in-place restore gate, and the absence of unsupported workload activation.

Owner independently verified GitHub Actions `BACKUP_RECOVERY_QA_ENABLED=false` after the protected 93-object recovered R2 acceptance run completed and cleaned up all objects. The staging QA batch flag cannot activate automatic work because its Cron is empty and the async feature is disabled.

**Still NO-GO:** (1) same encrypted archive used by both isolated Neon import and private R2 reconstruction with persisted signed/common provenance, (2) actual application Worker CPU/memory and injected interrupts, (3) production-safe versioned object namespace and reversible real tenant DB+R2 pointer routing, (4) controlled recovery of the ten audited privacy/security/retention tables, (5) real multi-school queue load/72-hour freshness, (6) a current independently verified Nipe offsite recovery point by an authorized admin/auditor, (7) signed commit-specific production approval and rollback readiness. No production Worker, Neon, R2, secrets or Paystack Live activation was modified by these tests.

## 14. Staging-only Worker runtime telemetry for CPU and memory acceptance

The draft Worker dispatcher now emits **sanitized staging-only** `qa_checkpoint_verified`/`qa_checkpoint_failed` events with phase, selected stage batch and **wall-clock elapsed milliseconds**. No school name, student record, email, user ID, backup key, object path or encryption secret is emitted by these checkpoint-completion events. A 15-second elapsed-time guard prevents beginning a *second* staging QA stage late in a shared invocation; it is **not** a CPU hard limit. The feature stays OFF and staging has no Cron triggers.

**CPU is not wall time.** When an authorized synthetic staging load is eventually enabled, correlate each Cron invocation in Cloudflare Workers Logs to the platform's `$workers.cpuTimeMs`, wall duration, invocation outcome and `exceededCpu`/`exceededMemory`. Record percentile and maximum CPU values, memory allocation profiles (128 MB *isolate-wide* budget), step throughput, retry events, queue delay and a 72-hour completion simulation. Query/filter documentation:
- https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- https://developers.cloudflare.com/workers/observability/query-builder/
- https://developers.cloudflare.com/workers/observability/profiling-in-production/
- https://developers.cloudflare.com/workers/platform/limits/

Do **not** enable `BACKUP_ASYNC_VERIFY_ENABLED` on production, install proposed migration 0092 on Nipe, enable staging Cron or promote the QA two-tenant batch solely because code compiles. Required protected authorizations are distinct from the completed R2 transfer opt-in. An acceptance report must establish zero resource exceptions and sufficient per-school recovery margin under representative, isolated synthetic workload, not simply the theoretical 40-hour ten-school model.

## 15. Nipe administrator backup-screen evidence and integrity-rehearsal wording (2026-12-06)

The school administrator provided a screenshot of **Nipe International School → Backup & Restore** on 2026-12-06. The newest full backup dated **2026-12-06** shows **Completed / Not Tested**. Three older manual backups, dated **2026-12-03**, **2026-11-29**, and **2026-09-27**, show **Completed / Verified**. The automatic backup policy is configured as **Off** even though the account is eligible for weekly or monthly scheduling. Download ZIP, Verify and Recovery test buttons are visible. This screenshot does *not* display independent recovery-test results, current off-site copy attestation or proof of a successful isolated school restoration. It is not evidence of corrupted backup data either.

**Critical implementation distinction:** On the current deployed `main` branch, `worker/src/backup-service.ts` `verifyBackup` decrypts an encrypted manifest, database snapshot and each R2 object **within one Cloudflare Worker request**, checks database and protected-object checksums, then writes `verification_status='passed'` on success. The `runRecoveryTest` handler invokes that **same `verifyBackup` function**, records a recovery-test history entry and explicitly leaves production data intact. It **does not** replay the database to a fresh Neon database, reconstruct an isolated R2 object namespace or exercise cutover/rollback. Therefore the existing **Verified** badges and historical **Recovery test passed** records are *integrity rehearsal evidence*, not independent disaster-recovery certification. For the large Dec 6 archive the legacy one-request verification previously exceeded Worker CPU and left the latest test **Not Tested**. Avoid repeatedly clicking the production **Verify** or **Recovery test** controls before the certified, durable stage-by-stage verifier is deployed and enabled.

**Draft PR #141 UI/API correction:** `schedulePolicy` now reports `integrity_verification_available` only if both the Worker feature flag and the tenant's backup-journal schema are ready. It explicitly returns `independent_restore_certified:false`. `frontend/parity-enterprise-workspaces.js` hides the misleading actions when the feature is not ready, identifies the former Recovery test action as **Integrity rehearsal**, warns that prior Verified records do not certify a separate Neon + R2 restore, and retains secure Download ZIP access for completed archives. The server-side execution gate remains enforced, and `tests/backup-recovery-claims.test.mjs` protects the distinction. **Not deployed** to Nipe, because production DR certification is still NO-GO.

**Next release gates:** Produce a complete staging Worker CPU/memory acceptance on the real synthetic 167MB workload; validate a single authenticated ZIP feeding both a pristine Neon database and an isolated R2 prefix in one auditable recovery record; prove safe rollback and protected audit/privacy-table handling. Then obtain authorized off-site copy and independent restore evidence for a current Nipe backup. Enable the stage-by-stage verification and, if approved, a licensed weekly backup policy only after the staging release gates pass. Do not infer a backup is recoverable merely because it is downloadable.

## 16. Interrupted Worker recovery and manual audit of stranded legacy rehearsals (2026-12-06)

**Nipe evidence:** The final horizontally scrolled administrator screenshot establishes **three** `encrypted_restore_rehearsal` records in `Processing`, each with `checked_rows=0` and no `Completed At`: one December 6, two December 3. The completed December 3 rehearsal checked **1,558** rows; the November 29 rehearsal checked **1,223** rows. The latest Dec 6 full backup is `Completed / Not Tested`. None of these facts establish backup corruption or a successful isolated disaster recovery. The current connector login does **not** have SELECT access to the protected Nipe `recovery_test_runs` or `backup_exports` tables, and no production row has been changed.

**Supabase reference fidelity:** The preserved read-only Supabase ZIP `/Edusentia-Enterprise/Core Reference/Supabase/Edusentia-Enterprise-supabase repository.zip` contains `backup_restore_security_and_audit_hardening_v1.sql`, which requires MFA-qualified System Administrator access and lifecycle audit events. These principles inform the Neon implementation while the two database editions remain independent.

**Resumable Worker engine:** Proposed `0092_backup_async_verify_jobs.sql` uses one durable journal per backup, ordered `manifest → database → objects → finalize` checkpoints, one encrypted R2 object per stage, expiring CAS UUID leases and retry counters. A claimed stage that loses its Worker execution is eligible for reclaim after lease expiry; old lease tokens are rejected and already committed object offsets are preserved. The exhausted retry budget now ends the job and corresponding rehearsal as **`interrupted`**, with backup verification set to **`not_tested`** rather than claiming corrupt ciphertext. Actual cryptographic checksum failure remains `failed`. The previous automatic `backup_async_reconcile_legacy()` mass update has been turned into a deliberate no-op and removed from the Cron invocation.

**Audited legacy review, QA only:** Added `database/proposed/0095_backup_recovery_interruption_audit.sql`, installed **only** on disposable Neon QA database `edusentia_backup_verify_interruption_qa` on branch `br-wandering-waterfall-be97d8zz`. It permits `recovery_test_runs.status='interrupted'` without modifying `backup_exports`, creates a restricted unique-per-run reconciliation ledger, a deny-UPDATE/DELETE trigger and a parallel `audit_log` lifecycle event. `backup_recovery_review_candidates(actor)` provides a read-only preview of old `Processing` runs, and `backup_recovery_reconcile_one(run,actor,expected_started_at,reason)` only accepts a **specific** run that is older than 60 minutes, still `Processing`, has no completed timestamp, points to a completed full backup, has no active async journal, and matches an MFA-qualified System Administrator's authenticated transaction context. Concurrent modifications, replays, missing MFA and a wrong actor are refused. Reasons distinguish unconfirmed Worker exit from suspected CPU-limit or operator-confirmed exit. The default UI reason remains **unconfirmed**, not a conjecture about the specific Nipe production failure.

**Real isolated Neon QA acceptance:**
- Installed migrations 0092 and 0095 in a fresh QA tenant clone and revoked temporary schema CREATE rights.
- Manually reviewed one synthetic two-hour-old unfinished rehearsal: missing MFA rejected; one auditable `interrupted` transition and two independently retained audit records inserted; repeated reconciliation rejected; underlying synthetic full backup `verification_status='not_tested'` unchanged.
- Additional synthetic verification job completed all `manifest/database/2 objects/finalize` journal stages, with expired lease reclaim, rejection of the old lease, and exact counters `2 objects/30 bytes` retained. A separate exhausted-retry recovery job transitioned to `interrupted` without setting its full backup to `failed`. The SQL journal state-machine test does not substitute for checking actual encrypted objects in the Cloudflare Worker.
- Reapplied the audit migration with append-only trigger and verified **both UPDATE and DELETE are denied**, the original evidence record remains, the runtime role has no direct ledger SELECT/UPDATE and temporary schema CREATE permissions are revoked.
- The two proposed migrations are **absent from production Nipe** and the active QA parent; both are tested in GitHub's disposable PostgreSQL 17 acceptance job. The Worker Quality Gate also statically protects the MFA/feature-flag/certification distinctions.

**Feature-gated interface:** The draft Worker exposes `recovery_review_candidates` and `recovery_reconcile_one` only when `BACKUP_RECOVERY_RECONCILIATION_ENABLED=true`, all required SQL objects exist, the caller is a licensed System Administrator with MFA and the per-school SQL context matches the actor. Its default is **unset in production** and explicitly **false in staging**. The draft Backup & Restore page offers an optional preview and per-record in-app confirmation modal only when the feature is enabled. It never reconciles merely because the page is opened, and never deletes backup objects. An approved operator must inspect each specific stale record; the historical status is `Interrupted`, not `Failed` or `Corrupt`.

**Official release remains NO-GO:** Do not install 0092/0095 on Nipe, merge PR #141, enable backup Cron/reconciliation flags, run another production Verify/Recovery test, or issue a recovery certificate until full isolated cryptographic Worker load, same-archive Neon+R2 reconstruction, real rollback and offsite recovery proof pass. Retain the original three stranded Nipe records for future authorized operator review.


## 10. Protected evidence inventory and category review (2026-12-07)

**Draft, QA-only progress on issue #143.** The synthetic authenticated-archive verifier now records a *row count and canonical JSON SHA-256 per table* for **all ten excluded privacy, retention, security, audit and diagnostic tables** in `QA_RECOVERY_EVIDENCE.json`. Three explicit categories prevent a false statement that the 54-table operational restore covers all 64 backed-up tables:

- `privacy_retention_review_required`: `data_retention_policies`, `privacy_requests`.
- `security_audit_immutable_archive`: `security_events`, `security_verification_runs`, `recovery_test_runs`, `audit_log`, `audit_log_archives`, `audit_log_archive_entries`.
- `diagnostics_retention_review_required`: `client_error_events`, `system_maintenance_log`.

The sidecar stores only table names, category, count, SHA-256 and `ARCHIVED_NOT_REPLAYED` disposition, not sensitive row contents. The **complete, separately authenticated source ZIP and recovered QA database snapshot remain required**. Before even attempting the limited 54-table fresh-Neon QA import, `validated_payload()` now rechecks every fingerprint and count against the SHA-bound 64-table recovered snapshot. Missing, tampered, or incorrectly categorized evidence fails closed. Synthetic fixtures now include nonempty protected privacy/audit records and negative tamper tests.

**Limitations:** These SHA-256 records are integrity evidence, not an externally signed immutable offsite archive or approved legal disposition. The ten excluded tables are **not imported into operational Neon, not discarded from the authenticated candidate, and not claimed as recovered to production**. An authorized privacy/legal retention policy, independent archival storage, secure restoration or reconciliation for each class, and live application validation are all still required for 64-table disaster recovery certification. The source Supabase implementation was consulted as a read-only audit/business-rules reference, not as permission to copy Supabase Storage/Auth code into Neon. This enhancement is on draft PR #141 only and does not change a production schema, live R2 object or school record.

**CI gate:** run `Backup recovery ZIP bounded-memory acceptance (synthetic only)` on the exact final commit and require passing synthetic 167 MB/93-object, tamper, protected-record, and candidate-import tests. Real R2+Neon same-archive acceptance and the 72-hour multi-school freshness requirement remain separate release blockers.
