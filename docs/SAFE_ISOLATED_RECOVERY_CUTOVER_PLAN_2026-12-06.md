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
