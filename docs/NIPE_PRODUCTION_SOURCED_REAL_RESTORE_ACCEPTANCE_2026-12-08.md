# Nipe International School: Real Production-Backup Restore Acceptance Plan
**Status:** Proposal, engineering design only. **No restore authorized by this file; do not merge or deploy until implementation and security review.**  
**Date:** 8 December 2026  
**Scope:** Real Nipe production backup, real Nipe school data, existing Neon production project, existing Cloudflare account. No synthetic QA evidence may be used to claim that the school is recoverable.

## 1. Owner requirement and interpretation

A restoration test is passed **only when the actual encrypted backup captured from Nipe's production system has been fully decrypted, applied to an isolated destination using the production application's restore implementation, and validated by independent database, storage, identity, authorization, and application checks**. The existing backup checksum check and in-memory rehearsal remain useful but must display **"integrity verification"**, not **"real restoration passed"**.

**Production source is mandatory; destructive writes to the live production tenant are forbidden for routine testing.** "Production-based" means real production backup, production-compatible application code, the existing production Neon project/account, and the existing Cloudflare account. The isolated recovery database, application route, and R2 namespace must never accept the school's ordinary user traffic.

A true in-place restore of the database currently serving Nipe may be considered **only for a declared incident or a separately approved downtime/cutover exercise**, after full rollback safeguards and explicit outage consent. It is not permitted as a routine backup test.

## 2. Confirmed implementation gaps (source-code review and read-only production inspection)

- Current `worker/src/backup-service.ts` `runRecoveryTest` calls `verifyBackup`, reconstructs JSON in memory and checksum-verifies R2 objects. **It does not install a target database or write restored objects.**
- `worker/src/restore-service.ts` `executeRestore` invokes `school_restore_clear_operational_data`, applies listed tables, reconciles identities, and writes/deletes objects under the tenant R2 prefix. It uses **multiple database transactions plus separate R2 operations**, so it is not an all-or-nothing cross-system transaction. Calling the existing live `Restore backup` UI is unsafe for routine recovery testing.
- Backup `TABLES` contains 64 database datasets (65 inventories including `auth_users`). `RESTORABLE_TABLES` processes 54. Ten backed-up audit, security, retention, recovery, and maintenance datasets are not replayed. Some of these may deliberately require non-destructive, append-only recovery rather than replacement. Either way, this must be covered by the recovery acceptance contract.
- The actual Nipe production tenant contains 21 tables in the `finance` schema, including `finance.payments`, `finance.fee_transactions`, `finance.invoices`, and payroll objects; the 64-entry portable backup export lists no finance datasets. The present package **must not be certified as a complete full-school financial/operational restore** until coverage and Paystack reconciliation are proven.
- The latest inspected full backup completed 6 December 2026; its integrity check passed on 8 December with 65 inventories, 1,934 rows and 93 R2 objects. That is a verified **historical** backup and not proof of a fresh point-in-time restoration. An updated production backup and its post-export verification are prerequisites for final acceptance.
- Production `school_restore_jobs` had zero jobs and zero completed restores at the read-only audit. Successful in-memory rehearsal entries do **not** count toward a real restoration certificate.
- Supabase reference `school_restore_begin`, `school_restore_apply_table`, `school_restore_clear_operational_data` signatures were reviewed. Keep Supabase as reference for root cause, do not mix Supabase and Neon tenants or credentials.

## 3. Isolation architecture using the *existing* provider accounts

1. **Live source:** Nipe production tenant in the existing Edusentia production Neon project; actual new encrypted `NISB2` ZIP and corresponding versioned manifest from its existing Cloudflare R2 storage. Source reads only; no production mutation after the explicitly approved fresh backup and metadata registration.
2. **Destination database:** protected, short-lived child branch in the **same production Neon project**, with a dedicated **empty Nipe recovery database** created from the current production schema and migrations. Do not use the separate synthetic QA project. Do not infer restore success from a branch clone that already contains the records; prove the empty destination was populated from the ZIP.
3. **Destination object storage:** dedicated recovery-test R2 bucket in the **same existing Cloudflare account** (not a second Cloudflare account), restricted to the recovery service. A separate bucket is preferred over merely sharing the live tenant key prefix because `reconcileBucket` deletes keys that are not in the expected inventory. No production bucket delete/list/write permission should exist on recovery credentials.
4. **Application runtime:** production-code-equivalent recovery Worker with separate secrets, separate database role, pinned production release revision, and **no public school routes**. Disable all actual billing/merchant captures, payment webhooks, emails, SMS, automatic notifications, scheduled jobs, and outbound integrations. Permitted real smoke tests must be read-only on the restored data.
5. **Scope guards:** all restore APIs reject destination project/branch/database equal to live primary; require an exact signed job binding for Nipe tenant, backup ID, destination ID, Cloudflare recovery bucket, operator MFA and explicit `isolated-production-restore` mode. No fallback to live DB credentials or live R2 bindings.
6. **Privacy:** real school data remains restricted to authorized production recovery personnel. Mask details in logs and reports, encrypt backups, segregate credential access, use time-limited retention and auditable cleanup. Never place database URLs, decrypt keys, school records or R2 object bytes in GitHub logs or ChatGPT.

## 4. Required engineering changes before execution

- Create a true isolated restore worker path that reuses the production restore validation and data-loading behavior but **cannot invoke production R2 reconciliation**. Compare separate destination database and R2 binding against an allowlisted recovery-target manifest before each write.
- Build a backup coverage matrix for all active modules: academic records, users/auth metadata, student/guardian links, attendance, reports, certificate PDFs, 8 protected file categories, audit/security and retention histories, and all 21 finance-schema tables. Explicitly identify any nonportable data and the independently recoverable source.
- Require a signed and immutable manifest with the snapshot date, school/tenant identity, schema revision, backup ID, encrypted payload digests, expected per-table row counts and R2 object hashes. **Do not claim complete recovery when any required data class is excluded.**
- Implement financial cross-checks using read-only merchant settlement/Paystack transaction references and local invoice/payment/fee ledger integrity. Never emit live payment, issue refunds, trigger payments, or replay webhook side effects in tests.
- Reconcile real user IDs without sending password resets or emails to actual parents/staff; assert that credential/SSO recovery steps are documented. Restored passwords are not part of the portable backup.
- Add a production admin-only **Run isolated real restore test** command, separate from the existing destructive **Restore backup** action. The current red button must not become the test trigger.
- Record a durable per-run state machine: `queued` → `validating` → `restoring_database` → `restoring_objects` → `checking_business_invariants` → `passed` / `failed` / `interrupted`. A missing/aborted step is never `passed`.
- Produce redacted, signed recovery evidence tied to backup ID, release SHA, target IDs, completed timestamp, row counts, SHA-256 hash matches, object byte and object counts, authorization checks, payment reconciliation, RTO and RPO.

## 5. Acceptance test checklist

| Gate | Pass criterion |
| --- | --- |
| Source identity | Signed manifest belongs to Nipe and matches verified production source |
| Independent empty target | Exact protected destination is empty at start and isolated from live writes |
| Database reconstruction | All required portable tables actually loaded; snapshot counts and key checks match |
| Constraints / references | Foreign keys, policies, triggers, functions, grants, tenant boundaries and integrity queries pass |
| Authentication | Test credentials and account mapping work under isolated service; live users receive no notifications |
| R2 restoration | Every protected object from manifest written and independently re-read from the recovery-only bucket; SHA-256 matches |
| Functional checks | Read-only school dashboard, class registers, reports, PDFs, student records, staff assignments and role restrictions work |
| Finance & payments | Real fee/payment/invoice data are recoverable and reconcile read-only against merchant statements; no financial side effects |
| Security / audit | Access controls are enforced; audit and statutory retention histories are recoverable without mutating live records |
| No production effects | No writes/deletes on live database, production R2 objects, users, payments or live school routes |
| Recovery objectives | Measured restore duration (RTO) and backup age/data loss window (RPO) within approved limits |
| Certification | All mandatory gates pass, restore job closes, independent evidence persists and operator signs off |

**FAIL** on any missing mandatory backup scope, skipped critical validation, missing object, row-count mismatch, unauthorized side effect, unverified payment ledger, or incomplete user recovery. Do not relabel an in-memory rehearsal as real restoration.

## 6. Runbook and release gates

**Phase A: read-only production inventory.** Inspect exact tenant, code, backup versions, table coverage, services, R2 bindings and payment exposure. Validate recovery project/branch isolation and role-level permissions.

**Phase B: coverage remediation.** Fix archive completeness and isolated restore routing based on production code; compare Supabase reference logic before modifying Neon. Verify production deployment remains unchanged. Add synthetic unit tests only as developer evidence, never as proof that Nipe is actually restored.

**Phase C: controlled real-data recovery.** Create a fresh, verified live Nipe backup (separately authorized normal operational backup). Provision a protected child branch and empty restoration database within the production Neon project; use a separate bucket in the same Cloudflare account; run the isolated production restoration and record every step.

**Phase D: full functional evidence.** Validate database, file hashes, user role/permission behavior, school workflows, financial reconciliation, and recovery objectives. Record `real_restore_e2e` results in the production school's admin recovery history only after verifiable completion.

**Phase E: owner review.** Show production dashboard badges separately: `Backup verified`, `In-memory rehearsal passed`, `Real isolated restore passed`, `Full-system recovery certified`. Only the final state may claim school-wide recoverability, and only when financial, audit, and protected media coverage are complete.

**In-place disaster restore:** reserved for a real incident / separately approved cutover with a scheduled maintenance window, verified pre-action independent backup, locked live write traffic, an explicit rollback procedure, dual authorization, verified funds/merchant reconciliation and post-cutover validation. Never casually click the current **Restore backup** button to test.

## 7. Engineering milestone: read-only coverage enforcement

The draft implementation contains:

- `scripts/nipe-production-recovery-coverage.mjs`, which extracts the **live code's** 64 backup datasets, 54 restore datasets, and eight protected storage buckets, and compares them with Nipe's 21 verified production `finance` tables. Its default result is `NO_GO_INCOMPLETE_COVERAGE` with exact dataset names; it never opens a database connection, decrypts student records or writes objects.
- `tests/nipe-production-recovery-coverage.test.mjs`, checking that missing recovery/audit history and missing finance datasets cannot be mistaken for successful real restoration. Even a caller-supplied positive `realRestoreEvidence` cannot make a static inventory audit issue a passed restoration certificate.
- `.github/workflows/nipe-production-recovery-coverage.yml`, a credential-free pull-request regression check. A green result means incomplete coverage was correctly detected, not that school recovery has passed.

**Live Nipe finance row census:** a read-only `COUNT(*)` was run against every one of the 21 actual finance-schema tables, each currently returned **0 rows**. This is a current observation, not a permanent exemption: recovery still needs complete finance-schema portability and read-only payment reconciliation before receiving full-system certification.

**Missing backup-to-restore replay:** `data_retention_policies`, `privacy_requests`, `security_events`, `security_verification_runs`, `recovery_test_runs`, `audit_log`, `audit_log_archives`, `audit_log_archive_entries`, `client_error_events`, `system_maintenance_log`. These may need separate append-only preservation instead of destructive replay, but must be accounted for.

**Next implementation dependency:** enumerate finance ownership and forward-compatible export/replay mappings; implement the isolated worker and R2 destination bindings; then run a genuine encrypted ZIP restore and independently attest the outcome. This phase has performed no database or R2 writes and does not install, deploy or certify the recovery path.

### Recovery UI truthfulness milestone

The draft frontend now calls the existing `recovery_test` action **In-memory rehearsal**, and describes success explicitly as checksum verification without database or R2 restoration. The live **Restore backup** panel warns that the operation replaces operational school data and may overwrite or delete files, and must not be used as a routine test. The backup creation description acknowledges that only currently supported datasets are included. The frontend warning **is not** a completed isolated-restoration feature and cannot serve as a substitute for server-enforced isolation.

The pull-request workflow runs the offline `tests/nipe-production-recovery-ui-contract.test.mjs` to prevent accidental reintroduction of misleading "Recovery test passed" language.

## 8. Production target safety and whole-catalog scope milestones

The **read-only 8 December 2026 production inventory** of Nipe's actual Neon tenant `edusentia_nis_000001` lists **274 physical application/user tables** across nine schemas. The production backup code lists **64** datasets and the current restore worker replays **54**. On an exact table-name match, **220 physical production tables are not classified as both backed up and restored**. This is a conservative scope accounting, **not** proof that all 220 contain school data or that 220 must be blindly restored: sessions, app infrastructure and audit tables may instead require explicit separate recovery policies. No category may be silently excluded from full recovery certification.

| Physical schema | Total physical tables | Not classified as backed-up and restored |
| --- | ---: | ---: |
| academics | 40 | 40 |
| app | 17 | 17 |
| audit | 2 | 2 |
| authn | 6 | 6 |
| documents | 16 | 16 |
| finance | 21 | 21 |
| public | 142 | 88 |
| services | 29 | 29 |
| storage | 1 | 1 |
| **Total** | **274** | **220** |

- The snapshot of **table names only** is `config/nipe-production-recovery-schema-inventory-20261208.json`; no student records, passwords, payment details, connection secrets or encrypted backup objects were read or committed.
- The `scripts/nipe-production-schema-scope-audit.mjs` and companion tests fail closed when production data categories cannot be reconciled with backup/replay coverage. A static schema snapshot must be refreshed and independently confirmed against the actual production catalog before any future execution.
- The `scripts/nipe-production-isolated-target-gate.mjs` evaluates production-source identity, use of the existing production Neon project, a protected and distinct child branch/empty recovery database, a separate recovery-only bucket in the **existing** Cloudflare account, no permissions to mutate live R2, blocked outgoing payment/email/SMS/webhook/scheduler side effects, fresh explicit owner MFA authorization, full coverage and provider identity evidence. **Even a clean static policy evaluation returns `restoreAuthorized: false` and `certified: false`.** Only a separately reviewed, server-enforced Worker may authorize physical restoration.
- Tests cover live-branch and live-database refusal, cross-project refusal, missing branch protection, shared bucket or live delete permissions, payment/notification side effects, and missing financial backup coverage.

**Current certification state remains NO-GO.** A physical full school recovery test has not occurred, no recovery R2 bucket or production Neon child branch was created by this PR, and the existing worker remains unchanged. The target guard is a tested building block and must not be advertised as an already deployed recovery control.

## 9. Production encrypted ZIP input and atomic recovery findings

**Real package ingress adapter added:** `scripts/nipe-production-zip-input.mjs` accepts encrypted NISB2 ZIP bytes, an owner-approved expected production backup UUID and a privately injected encryption key, then validates the encrypted manifest, index identity, exact declared ZIP entries, required data inventory, database SHA-256 and row counts, and the hash and length of every encrypted protected object. It additionally verifies the `public.school_settings.tenant_code` value **inside the decrypted database** equals `NIS-000001`. The data-decryption/verification logic reuses `scripts/nipe-isolated-recovery-contract.mjs` and enforces declared ZIP expansion bounds. The adapter returns redacted verification counts only. Its status is `NIS_ARCHIVE_INTEGRITY_VERIFIED_PROVENANCE_PENDING` and it always returns `productionSourceIndependentlyAttested:false`: a ZIP can self-declare Nipe's tenant code and an expected backup UUID, so **only a separate server-side read of the authenticated Nipe production backup record and immutable storage proofs can establish provenance**. Neither passing this check nor passing the school-identity check attests production origin or real database restoration.

**Security characteristics:** No secret is accepted through a public endpoint or command-line switch. The adapter never opens database connections, modifies production, writes an R2 object, invokes payment or messaging integration, or returns school records. All ZIP regression tests use artificial synthetic records and a deliberately fake AES-GCM key. A green test proves only that the adapter can parse its synthetic encrypted test fixture, **not** that the real Nipe ZIP has been restored.

**Existing backup manifest now explicitly declares** `recovery_scope.kind='portable_core_subset'`, `full_school_recoverable=false`, `finance_schema_included=false`, `physical_restore_tested=false` (for backups created from the draft Worker code in future, subject to deployment). The `runRecoveryTest` API now returns `recovery_method='in_memory_checksum_rehearsal'` and flags that neither database nor protected storage was physically restored. Old exported ZIP files remain unchanged and cannot acquire the new manifest fields retroactively.

**Supabase reference implementation fidelity audit:** in the reference project, `school_restore_clear_operational_data` initializes a staging area without deleting live operational tables, while `school_restore_apply_table` stages table data and invokes `school_restore_commit_staged` on the last table. The current Neon `school_restore_clear_operational_data` deletes operational data, and its Worker then runs separate `tenantTx` calls for individual tables and R2 restoration. A real isolated recovery executor must preserve the reference's **stage-then-commit** safety principle rather than importing data through the existing live Neon destructive path. It must never claim that a clean static preflight or a checksum rehearsal constitutes a physically restored school.

**Release blocker:** the encrypted ZIP adapter can validate a real Nipe source archive when securely supplied, but does not yet have a separate destination PostgreSQL/R2 writer, an atomic staged import, a complete multi-schema archive or post-restore functional acceptance. Its current `realRestorationCertified` result is **always false**. Do not invoke Nipe's existing red **Restore backup** button to test.

## 10. Isolated import and protected-object stage primitives

The code in this draft PR now includes two deliberately **synthetic-only** restoration primitives. Neither is a live Worker endpoint, CLI command, or database/R2 deployment.

### Staged PostgreSQL importer

`scripts/nipe-isolated-atomic-import.mjs` accepts synthetic row sets, an exact recovery-only database name and a caller-supplied transaction adapter. Under the **only enabled** `SYNTHETIC_TEST_ONLY` mode, it:

1. Refuses live database names, all other modes, non-`public` schema names, duplicate/overlong SQL identifiers, unknown row fields, oversized inventory and malformed row shapes **before any connection**.
2. Inspects the connected database identity from **inside** the transaction. Refuses mismatched database names and any nonempty destination tables.
3. Stages **all tables** in temporary PostgreSQL tables, validates each staging row count, then inserts each allowed row set while remaining in **one transaction**.
4. Checks committed-destination row counts before permitting its injected adapter to commit. Test adapters demonstrate that a failure in the second table or staging counts rolls back every earlier table insert.

The module cannot be invoked against a real Nipe database without modifying its explicit production-mode refusal and implementing a separately reviewed provider-attested executor. The test is **not evidence of real school data restoration**, and the synthetic query adapter cannot independently prove PostgreSQL semantics in all real schemas. Before production enablement, the importer needs FK/unique/trigger/RLS/identity-sequence handling, verified column metadata, full multi-schema inventory, real role restrictions, migration compatibility and an actual isolated Neon transaction test.

### Recovery-only R2 writer

`scripts/nipe-recovery-only-object-stage.mjs` stages synthetic objects using an injected fake bucket whose name must match a recovery-only pattern. It:

1. Requires `SYNTHETIC_TEST_ONLY`, a recovery-run-specific object prefix, valid protected-file category, safe file path, unique name, SHA-256 digest, declared byte limits and aggregate maximum **512 MiB**.
2. Validates the **entire inventory** and checks that destinations are absent before putting a single object.
3. Uploads bytes, reads each object back and verifies its original SHA-256 and length. The module contains no delete operation and never references the live R2 binding.

**Important:** A bucket name field provided by a fake or arbitrary adapter is **not independent Cloudflare identity proof**. The real executor must obtain a dedicated recovery-only binding with no permission to read or modify the live bucket and verify bucket IDs against Cloudflare before uploads. Cross-system PostgreSQL/R2 atomicity does not exist; a recovery coordinator needs a durable resumable state machine and isolated-bucket cleanup for failures.

### Current test and deployment boundary

`tests/nipe-isolated-atomic-import.test.mjs` and `tests/nipe-recovery-only-object-stage.test.mjs` are included in the read-only recovery contract workflow. A green result confirms only that the **synthetic transaction and fake R2 adapters** enforce the specified failure behavior. It cannot make any production recovery claim.

To turn these primitives into a real Nipe restoration, first satisfy the complete-school coverage audit, create a provider-verified protected recovery-only branch/database **inside Nipe's existing production Neon project**, obtain an independent recovery-only R2 bucket binding in the existing Cloudflare account, then implement the signed and audited production executor. The owner-approved encrypted ZIP and a fresh authenticated backup record must be used as the actual source, and physical recovery plus school workflow checks must produce independent pass/fail evidence.

## 11. Real PostgreSQL integration and fail-closed recovery orchestration (engineering milestone)

### Tested real PostgreSQL semantics using a disposable synthetic service

The draft CI workflow now provisions a `postgres:16-alpine` service on GitHub Actions at `127.0.0.1`, under a deliberately synthetic PostgreSQL user and recovery-only database. It uses the independently version-pinned `pg@8.23.1` client **only inside CI**. The test source `tests/nipe-real-postgres-atomic.test.mjs` refuses any nonlocal hostname, other user/database identity, or missing synthetic CI gate.

Actual PostgreSQL operations, not mocks, verify that:

- A parent class and dependent student are staged and committed in a single transaction.
- A foreign-key failure in the second table produces PostgreSQL SQLSTATE `23503` and rolls back the first table.
- An already-populated target table remains unchanged after attempted import.
- A live production database name is rejected before invoking the transaction adapter.

These tests demonstrate a concrete **database atomicity property** of the current synthetic, public-schema importer. They do **not** import real Nipe student records, decrypt a Nipe ZIP, recover the complete nine-schema estate, write into Neon, or restore Cloudflare R2. Full-schema constraints, identity sequences, permissions and transactional compatibility still need a separate isolation-tested implementation.

### Recovery coordinator

The synthetic-only `scripts/nipe-isolated-recovery-coordinator.mjs` now wires together a strict phase sequence through injected adapters:

1. Operator-independent preflight of isolated target, denied live writes, disabled outbound effects and explicit `synthetic_only` scope.
2. Recovery-only R2 object stage and mandatory object readback verification, **before** database import.
3. Atomic database import that reports verified table and row counts.
4. Read-only school application check, with no live notifications, payment actions or production data modification.
5. A restricted per-phase event journal containing only machine-defined statuses and bounded counts, not raw school data, keys, decrypted files or SQL.

Any R2, PostgreSQL, post-restore application or evidence-journal failure aborts and cannot return a passed status. When R2 was staged before a later failure, the journal flags that isolated object cleanup review is needed. Because PostgreSQL and R2 cannot be jointly committed as one transaction, a future production coordinator must implement provider-verified durable state, lease/concurrency protection, recovery-specific cleanup and resume behavior. All present coordinator tests use synthetic adapters and return `realRestorationCertified:false`.

### Actual production data outside portable backup scope

A read-only `pg_stat_user_tables` query against Nipe's live production database on 8 December 2026 identified nonempty **estimated** populations outside the present portable backup list, notably `authn.users` (~5), `authn.password_credentials` (~5), `authn.sessions` (~130), `authn.login_challenges` (~75), `audit.events` (~199), and `storage.object_metadata` (~514). These are **estimates**, not a consistent snapshot, and must not be presented as exact manifest row counts.

This separates truly required continuity data (user identity and authentication recovery, audit history and protected file metadata) from ephemeral security data (sessions, challenges), which may need invalidation rather than replay. Classify each table explicitly before broadening the archive. No student-level identity or payment data was fetched for this assessment.

**Still no-go for full Nipe disaster recovery:** no real production encrypted ZIP was physically imported, no separate production-project Neon recovery branch was populated, no recovery-only R2 bucket was populated, and no full application check was completed. A successful CI test is not a disaster-recovery certificate.

## 12. Verified production critical-data continuity and nine-schema logical restore tests

The 8 December 2026 read-only **exact COUNT(*)** inspection of Nipe's live production database confirms nonempty authentication identities and password credentials, MFA factors and recovery codes, audit trails, object metadata, tenant memberships and version history, and backup/recovery audit records. Its nontransactional per-table counts are recorded in `config/nipe-production-data-continuity-check-20261208.json` with **no data values, passwords, student names or R2 file contents**.

The `scripts/nipe-production-data-continuity-audit.mjs` and test file `tests/nipe-production-data-continuity-audit.test.mjs` cross-check those observations against **all 274 live physical table names** and the actual source-code export/replay inventories. The result is **NO-GO**: 14 active datasets have no documented complete direct portable export-plus-replay path (including 5 users, 5 password-credential records, 3 MFA TOTP factors, 200 audit events, 514 storage object-metadata rows and 1,143 audit-log entries). Twenty-two surveyed datasets require alternate recovery verification or a new direct restore mapping. The remaining **250 physical tables** are not yet individually classified in this targeted critical-dataset policy. The older 220-table gap measures a different concept: tables not simultaneously listed in the old export and replay inventories. Do not conflate these numbers.

Two additional active sources, **131 authentication sessions and 76 pending login challenges**, require explicit **invalidation** on recovery, rather than replaying access tokens that remain valid against live Nipe. Credential recovery, MFA continuity, session invalidation, and read-only application access checks are mandatory before accepting any physical clone.

The CI recovery workflow includes a new `tests/nipe-full-database-snapshot-postgres.sh` test, which uses PostgreSQL 16's genuine `pg_dump --format=custom` and `pg_restore --single-transaction` commands to recreate synthetic tenant, academic, auth, audit, document, finance, service and storage metadata tables across **nine PostgreSQL namespaces**. It validates restored data counts and foreign-key joins in a separate fresh database inside the isolated CI container. This is an engineering test of a whole-database logical backup mechanism, **not** a restore from a real Nipe encrypted ZIP, and does not cover the live Cloudflare R2 bytes.

**Production next gate:** choose a complete, documented recovery source that actually covers the full nine-schema database (a securely encrypted physical/logical snapshot in addition to the current NISB2 portable subset ZIP, or a new equivalent full-coverage encrypted archive), then independently reconcile every protected R2 object. The real school ZIP and complete database snapshot must be tied to the same agreed backup point to avoid inconsistent cross-system data. Do not deploy or operate a real restoration worker until this source completeness, privacy and destination isolation are verified.

## 13. Streaming encrypted full database snapshot and real R2 coverage finding

### Full PostgreSQL custom-format snapshot encryption

The new `scripts/nipe-full-pg-archive-envelope.mjs` wraps a PostgreSQL `pg_dump -Fc` stream in AES-256-GCM without retaining the plaintext dump as a backup artifact. The `NIPG01` format contains a version magic, a random 96-bit IV, encrypted archive bytes and a 128-bit authentication tag. It requires a 256-bit key supplied by the caller's secret manager and creates a permissions-restricted archive with an atomic, no-overwrite publication. A first pass authenticates the complete artifact and discards decrypted bytes. The second pass streams the same authenticated archive for restoration, rechecking the digest.

**This is a separate full-database format, not NISB2.** It does not include Cloudflare R2 objects or authenticate its own claimed school origin; server-signed production provenance, a provider-verified source identity and a consistent R2 snapshot are still mandatory. It never grants permission to restore a live database, and decryption output may only enter an isolated target with single-transaction, fail-closed PostgreSQL restoration.

The new tests `tests/nipe-full-pg-archive-envelope.test.mjs` and `tests/nipe-full-pg-archive-envelope-postgres.test.mjs` cover AES-GCM tamper rejection, wrong-key rejection, prevention of file overwrite and a genuine PostgreSQL 16 pipeline: **synthetic pg_dump → NIPG01 encrypted file → fully authenticated decrypt → fresh isolated pg_restore → verified nine-schema records and foreign-key reference.** A green CI result proves this engineering pipeline using synthetic test records, not a physical restoration of Nipe production data.

### Newly identified missing production R2 file category

A read-only production comparison of `storage.object_metadata` against the latest full backup's `backup_storage_objects` revealed **94 currently active protected-file metadata entries** in the known school categories, versus **93 protected objects captured in the 6 December 2026 full backup**. The category distributions reconcile by count for 57 student photos, 8 staff photos, 16 school-branding objects and 12 report-card templates. However, **one active `principal-signatures` metadata record has no corresponding object under that category in the prior backup.** The original source list contained `headteacher-signatures` but not `principal-signatures`. Frontend upload code and the reference-compatible principal-signature RPC explicitly use the latter category.

This is a **category-scope defect**, confirmed by database metadata and code. The comparison is between different timestamps, so it does not prove the same specific object existed on December 6; the actual Cloudflare object bytes have not yet been independently fetched. The scope omission nevertheless means the historical archive cannot prove a complete protected-signature recovery.

The draft `worker/src/backup-service.ts` now includes `principal-signatures` in **future** backup exports and enforces a fail-closed comparison between active protected metadata keys and actually archived objects, before and after the export. A missing object or changing active metadata fails the backup instead of silently reporting success. These safeguards are not deployed and will require production release review.

The **destructive legacy live restore BUCKETS list is intentionally unchanged**. Blindly adding `principal-signatures` there could delete existing signatures when an old ZIP without that category is restored. The offline recovery coverage auditor now explicitly reports `missingRestoreBuckets=['principal-signatures']` and prevents full-system recovery certification while that gap remains. The separate isolated restore worker must instead validate the complete manifest and restore into a dedicated recovery-only bucket.

The metadata-only category census and its limitations are stored in `config/nipe-production-protected-r2-census-20261208.json`, with no object keys, student records, filenames or secret values. Regression tests in `tests/nipe-production-protected-r2-parity.test.mjs` confirm the upload scope, future backup coverage, metadata reconciliation guard and intentionally unmodified destructive restore scope.

**Status:** all these improvements are draft-only. A new real production backup using the corrected scope and a provider-verified full encrypted database snapshot, both tied to a consistent Nipe recovery point, must still be generated and physically restored into an isolated environment before any pass/fail recovery certificate can be issued.

## 14. Provider recovery target actually provisioned (8 December 2026)

The following changes **have now been performed in the existing Nipe production Neon PROJECT only**, not in its live primary database:

- Created a separate child branch `br-morning-block-b5d9nn4y`, named `recovery/nipe-real-full-backup-20261208`, with parent `br-billowing-sun-b5jctvmk`. Verified branch state **ready**, protection **true**. Protected Neon branches cannot also be configured with an expiration date. This branch is not a temporary auto-expiring resource and must be explicitly cleaned up after sign-off.
- Created a small, auto-suspending read/write compute, endpoint `ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech`, capacity 0.25 CU minimum/maximum, suspend timeout 60 seconds. Compute and branch storage can incur provider charges.
- Created **empty** PostgreSQL database `edusentia_nis_real_recovery_20261208` inside that protected child branch, owned by `edusentia_owner`. Independently checked user/application table count **zero**, no copied application schema.
- Created dedicated role `nipe_isolated_restore_20261208` scoped to read/write access to this recovery database. Granted its necessary CREATE privilege on this target database and its public schema only. Provider-side read-only privilege checks confirm no superuser, no BYPASSRLS, no CREATEDB, no CREATEROLE, and **no CONNECT privilege to the cloned `edusentia_nis_000001` database** on the recovery branch. Verified target CREATE permissions and zero tables using the restricted role.
- The child branch inherently includes an isolated production point-in-time clone of all parent databases, which may contain confidential school data. That **branch clone is not evidence of actual backup restoration**; the separate empty recovery database is the ONLY authorized destination for physical ZIP/snapshot recovery. Do not expose the clone or connect it to the live Worker.

**No production primary database objects were overwritten by these actions.** The new branch, role and compute are real account changes and must be included in the privacy, provider cost and cleanup register. No encrypted Nipe source archive has been imported into the empty recovery database.

### Owner-private real export and import tools

The implementation draft now includes:
- `scripts/nipe-real-production-snapshot.mjs`: read-only PostgreSQL 17 full-database `pg_dump -Fc` from the pinned direct production endpoint using the owner role and privately entered credentials. Requires explicit authorization and a new private AES-256-GCM key. If the source `pg_dump` exits nonzero or its authenticated readback mismatches, **do not publish a completed backup**. Exports `NIPG01`, and explicitly marks Cloudflare R2 **not covered**.
- `scripts/nipe-real-isolated-db-restore.mjs`: pins the protected child branch, direct recovery endpoint, empty target database and dedicated scoped restoration role, requires a previously authenticated full encrypted archive and exact SHA-256, and uses `pg_restore --single-transaction --exit-on-error` with no live endpoint fallback. It then invalidates restored login challenges and sessions **in this recovery database only**, checks 274 schema tables and zero retained sessions/challenges, and reports **database restored only, R2 and school app validation pending**. No live restore path exists in the tool.
- `scripts/nipe-real-production-recovery-windows.ps1`: Windows operator launcher that collects direct URLs and encryption keys privately, requires exact approval phrases, invokes only the above isolated actions and clears its temporary environment credentials.
- `scripts/nipe-cloudflare-recovery-bucket.mjs`: owner-gated Cloudflare API helper. It first confirms the account contains live bucket `edusentia-enterprise-neon`, then creates only `edusentia-nipe-real-recovery-20261208`, verifies its R2.dev managed domain is disabled and it has no custom domain, and never accesses live objects. A separate scoped object-write credential is still required for actual R2 restoration.

The new code was exercised in CI with **synthetic source, database, R2 and Cloudflare API adapters**, not actual Nipe archive bytes or secret credentials. The recent attempt to use the signed-in Cloudflare browser automation was blocked **before execution** because its metered service wallet was out of funds; no recovery bucket was created by that tool. Creating the private recovery R2 bucket in the existing account is still a blocked provider action.

## 15. New Nipe production portable backup acceptance, December 8, 2026

Read-only queries of the **real** Nipe production database `edusentia_nis_000001` confirm that the corrected live Worker created a fresh full **portable subset** backup at `2026-12-08T19:12:12.820Z`, completed `2026-12-08T19:17:11.284Z`, and recorded `status=completed`, `verification_status=passed` and verification check `2026-12-08T19:21:28.807Z`. The record has `encrypted=true`, version `7.4.0`, an index/manifest/database archive path, **65 declared database datasets**, **1,964 declared database rows**, **5 declared auth users**, **95 protected R2 object inventory rows** and **169,399,862 total declared protected-file bytes**. No row-level school data or private storage names were collected for this QA evidence.

Independently comparing `backup_storage_objects.source_bucket/source_path` against the exact current `storage.object_metadata.object_key` paths confirms **all 94 actively tracked protected files** are represented in the 95-object backup. Category counts:

| R2 category | Active metadata records | Backed-up objects | Active records missing from backup |
| --- | ---: | ---: | ---: |
| student-photos | 57 | 57 | 0 |
| staff-photos | 8 | 8 | 0 |
| school-branding | 16 | 16 | 0 |
| report-card-templates | 12 | 12 | 0 |
| principal-signatures | 1 | 2 | 0 |
| **Total** | **94** | **95** | **0** |

The extra signature backup object may be a retained legacy R2 object. Its retention/ownership has not been separately verified, so do not delete it or claim it was duplicate data. The old December 6 backup contained **93** objects and **no principal-signatures**; the new backup has now recovered the category from the live R2 object inventory. All 95 new `backup_storage_objects` rows have `status=completed` and SHA-256 metadata; no checked checksum was absent. This inventory alignment is a meaningful production backup regression pass, **not** an independent decrypt-and-restore verification of all 95 R2 object payloads.

**Offsite custody is not attested:** the new `backup_exports.offsite_copied_at` field is `NULL`. This does not prove that the owner did not download the ZIP, only that the application's offsite-copy register has not recorded independent custody of this fresh artifact. The owner should store the downloaded ZIP on a secured external medium and retain encryption recovery material separately.

**Crucial limitation:** the 65-dataset NISB2 ZIP is still a **portable core subset** and excludes full auth password-hash/MFA, audit, finance and other PostgreSQL schema continuity. It cannot be the only source of a complete school recovery. The separate `NIPG01` encrypted whole-database `pg_dump` snapshot must be captured from real production with a separately guarded, private connection and then physically restored into the existing empty, protected `edusentia_nis_real_recovery_20261208` database. Cloudflare's separate private `edusentia-nipe-real-recovery-20261208` bucket was created and verified by GitHub Actions run #1 at 18:27 UTC. No actual NIPG01 production archive or R2 school files have been imported into these recovery targets.

**Acceptance: portable backup inventory PASSED; complete real Nipe disaster-recovery acceptance remains NO-GO.**

## 16. Current decision

**Production-source testing is approved as the design requirement; execution is NOT started.** A separate protected production-project Neon recovery branch, dedicated scoped role, minimal compute, and empty recovery database have now been provisioned. No live-primary data was modified. Cloudflare bucket creation and the backup completeness production deployment have since succeeded, as documented in Section 15. Actual encrypted full-database production export, physical import into the recovery database, protected R2 object restoration, application validation and disaster-recovery certification remain pending. The previous synthetic QA bootstrap PR #154 remains a separate engineering experiment and is not evidence of successful Nipe production restoration. The full Nipe disaster-recovery acceptance status stays **NO-GO** until actual production backup and file restoration plus independent application verification succeed.
