# Centralized multi-tenant recovery: security and release contract

**Status: Shared physical PostgreSQL + R2 recovery executor implemented in a protected draft. Full disaster recovery: NO-GO, NOT CERTIFIED until real service credentials, isolated execution and application acceptance succeed.**
This proposal supersedes the *approach* of Nipe-specific credentials in Draft PR #155, without merging or replacing that Nipe work.

## Shared service model
- Edusentia already provides each tenant's manual encrypted ZIP backup and plan-gated schedule, routed to its own database and R2 tenant prefix. Those portable ZIPs are **not** full PostgreSQL, finance, audit and authentication restoration archives.
- One platform-controlled recovery broker serves **all** schools. School admins log in with MFA. The server binds their authenticated tenant UUID, tenant code and derived database route against `platform.tenant_control` before any job.
- School identity is **not** authorization by itself. Clients cannot select a different tenant, database, R2 bucket, file prefix, or Neon branch. The authorization check uses registry `status=active`, `database_state=isolated_ready` and `database_name=edusentia_<normalized-code>`.
- The R2 credential broker holds **two platform parent access key IDs**, with separate source and destination bucket scopes, plus a privileged Cloudflare API token. For each verified tenant run it mints two short-lived Cloudflare R2 S3 sessions (900 seconds by default, 3600 seconds for large physical recovery) restricted to `tenants/<uuid>/` with source `object-read-only` and recovery `object-read-write`. It returns the session token only to the trusted executor, never to schools. Reference: https://developers.cloudflare.com/r2/api/s3/temporary-credentials/
- One separate private platform recovery bucket serves all tenants, with strict per-tenant prefixes. Its name must be configured, not inferred from the Nipe-only bucket. A destination tenant prefix must be empty for a new restore. In the **separate** recovery bucket, original keys are preserved so recovered `storage.object_metadata` references still work.
- Physical file copy reads the **restored** tenant database inventory; it rejects unknown categories, foreign UUID prefixes and unsafe paths, checks every file size, and verifies each restored object by SHA-256 readback. No production R2 write is permitted.

## Current code
- `worker/src/tenant-recovery-service.ts`: MFA + authoritative platform registry binding and fail-closed backend status/start action.
- `scripts/tenant-recovery-scope.mjs`: reusable validated school/database/R2 inventory policy.
- `scripts/tenant-recovery-r2-credentials.mjs`: broker for temporary, prefix-scoped R2 sessions.
- `scripts/tenant-recovery-r2-copy.mjs`: physically copies/checks scoped files **only after** a complete isolated database restore is already confirmed.
- `frontend/parity-enterprise-workspaces.js`: separate universal **Test Restore Safely** panel, disabled until the entire executor is ready.
- `tests/tenant-recovery-multitenant.test.mjs`: two-school synthetic isolation and fail-closed checks.
- `scripts/tenant-full-pg-archive-envelope.mjs`: AES-256-GCM authenticated streaming PostgreSQL archive codec (`EDPG01`).
- `scripts/tenant-full-pg-isolated-executor.mjs`: source registry binding, read-only `pg_dump`, archive authentication, offline table catalog, transactional restore to ephemeral socket-only PostgreSQL 17, session invalidation, and school identity/metadata reconciliation.
- `scripts/tenant-recovery-neon-attest.mjs`: independent read-only Neon production branch and compute endpoint attestation.
- `scripts/tenant-recovery-r2-provider.mjs`: verify provider-side private destination and construct tenant-prefix-limited temporary S3 adapters.
- `scripts/tenant-recovery-sql-qa.mjs`: real isolated SQL continuity checks for school identity, authorization sessions, protected files, finance, audit, and academic/report tables.
- `scripts/tenant-genuine-physical-recovery.mjs`: one-shot physical PostgreSQL + SQL QA + R2 copied-file readback pipeline, no false full certification.
- `.github/workflows/edusentia-multitenant-isolated-recovery.yml`: reviewed-main-only, owner-only manual processing on a temporary runner, with no network-exposed local PostgreSQL or persistent decrypted backups.
- `scripts/tenant-recovery-provision-bucket.mjs` and `.github/workflows/edusentia-create-private-recovery-bucket.yml`: create-only one-time shared recovery bucket, refusing public access.
- `tests/tenant-real-physical-recovery-contract.test.mjs`: synthetic integration and fail-closed contracts.


## Disabled-by-default launch controls
The Worker does not permit recovery dispatch until **all** server-only values exist:
`EDUSENTIA_MULTITENANT_RECOVERY_READY=true`, `EDUSENTIA_MULTITENANT_RECOVERY_APPROVED=true`, and a protected `EDUSENTIA_MULTITENANT_RECOVERY_DISPATCH_TOKEN`.
**DO NOT set these values yet.** The named generic workflow/executor is not deployed and the end-to-end physical PostgreSQL restore, isolated application testing, finance/audit acceptance and signed RTO/RPO evidence are not complete.

## One-time infrastructure for ALL schools, not one setup per tenant
- A private, distinct `EDUSENTIA_RECOVERY_TARGET_BUCKET` and a source `EDUSENTIA_RECOVERY_SOURCE_BUCKET`.
- Protected central-server configuration for `EDUSENTIA_RECOVERY_CF_ACCOUNT_ID`, `EDUSENTIA_RECOVERY_CF_API_TOKEN`, `EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID`, `EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID`; actual parent R2 secrets remain only in platform secret management. The existing Nipe bucket-metadata verification token must **not** be treated as a parent access key.
- The generic PostgreSQL physical executor is now committed. It restores into a fresh **tenant-only, socket-bound local PostgreSQL 17 database on an ephemeral runner**, not into a Neon branch cloned from other schools. Live source is read-only. This verifies a physical database and protected R2 restore **only if the real job has been run successfully**.
- A separate isolated **application deployment** bound to that restored tenant database and private R2 storage, with all production notifications, billing, webhooks and scheduled jobs disabled, is still required to test real school workflows. The current ephemeral local database is deliberately not network-exposed, so it cannot be treated as equivalent to a live recovery application.
- Physical test first with Nipe, then a second independent test school (synthetic if no second school is enrolled). Require manual release approval before enabling the protected recovery runner.

**Never merge or enable this as a fully functional disaster-recovery release on the strength of synthetic code tests alone.** Existing live Restore Backup still has its own risks and must not be used to validate this new isolated service. No new school administrator should ever manually create its own Cloudflare R2 token or database password for normal backup/restore.

## One-time account-owner configuration, still NOT performed by this repository change

1. Create protected GitHub environment `edusentia-platform-recovery` limited to `main` and require authorization to process confidential school data on temporary GitHub-hosted runners. Set `EDUSENTIA_RECOVERY_PRIVATE_PROCESSING_APPROVED=true` **only after a genuine organizational data-processing approval**.
2. Store server-only environment secrets: `EDUSENTIA_RECOVERY_PLATFORM_URL` (read-authorized master registry and tenant-db route), `EDUSENTIA_RECOVERY_PG_KEY_HEX` (random 32-byte encryption key as 64 hex characters), `EDUSENTIA_RECOVERY_NEON_API_KEY` (read-only control-plane), `EDUSENTIA_RECOVERY_CF_ACCOUNT_ID`, `EDUSENTIA_RECOVERY_CF_API_TOKEN` (scope capable of temporary-credential minting and bucket setup), `EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID`, and `EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID`. The Cloudflare bucket metadata Read token saved earlier in the Nipe environment cannot be assumed sufficient for token minting or bucket creation.
3. Store protected environment variable `EDUSENTIA_RECOVERY_PRODUCTION_HOST` with the independently verified production read/write endpoint host. All dynamic school database names are resolved from the registered tenant identity, never from the browser.
4. Use the protected create-only workflow once to create or verify `edusentia-platform-recovery`, with public access and custom domains **disabled**.
5. Provide *separate* parent R2 credentials, source read-only and destination read/write, and protect them in Cloudflare's token management. Each school's short-lived session remains limited to its own tenant prefix.
6. Execute a real production-data-to-isolation pilot for Nipe and independently verify actual PostgreSQL, active protected files **and encrypted historical backup objects**, SQL continuity, and isolated application operations. Record accepted RTO and RPO, protect the result, and only then authorize an appropriately reviewed production release.

The source Cloudflare bucket, production Neon databases and production app must never be altered by a recovery test. **No such real all-school physical job or independent application recovery acceptance has been performed through this draft.**

## Retained database pilot

The manual workflow supports three operations. `physical-test` exercises a fresh database export plus protected-file replay. `retain-database` verifies a live-derived PostgreSQL archive and retains every inventoried active protected object before committing the database archive in chunks under the tenant's private `pg-archives/v1/<run_id>/` prefix. `restore-retained-database` takes the same run ID, downloads the authenticated archive from recovery storage, and restores it into a fresh socket-only database without connecting to Neon or the source bucket. It verifies the signed file manifest against that restored database and reconstructs each file in a fresh private local directory. A run with missing or altered files fails. This local file destination still needs an application storage adapter for app acceptance. The manifest records the start of capture, school identity, length and digests. The HMAC key must be independent of the archive encryption key. A failed or partial upload without an authenticated manifest is unusable. Choose a fresh run ID for capture retries.

Configure the protected environment variable `EDUSENTIA_RECOVERY_APPROVED_TENANT_ID` to the single school approved for the pilot and provide the independent secret `EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX`. Escrow both keys in an authorized recovery vault before capture. Keep all admin release flags off. The capture is manual. Scheduled retention, expiration with minimum-copy protection, rotation and historical key selection, independent evidence of database/file point-in-time consistency, offline application QA, and measured RTO/RPO remain release gates. Synthetic archive tests do not certify a real school.

## Pilot infrastructure verified on December 9, 2026

The shared R2 recovery bucket was created with public access disabled. The GitHub environment is restricted to the main branch, requires owner review, and disallows administrator bypass. Its approved tenant ID was obtained from the live platform registry. Processing approval is limited to Nipe. The source read-only and target read/write account parents are restricted to their respective buckets and expire on January 8, 2027. Their IDs and bearer tokens are environment secrets. The physical job selects the corresponding parent bearer for each mint. Its separate Cloudflare metadata credential only needs bucket and public-access configuration reads. The retained restore step receives only the target parent for object access. Production acceptance remains pending.

## Read-only recovery acceptance checkpoint (2026-12-09)

The previously designated isolated Neon branch `br-morning-block-b5d9nn4y` contains database `edusentia_nis_real_recovery_20261208`, but **it has zero application tables**. The expected `public.students`, `public.school_settings` and `storage.object_metadata` tables are not installed there. This establishes that preparation of this destination did **not** complete physical restoration. Never certify disaster recovery on the basis of its existence.

Draft PR #159 now restricts Cloudflare temporary R2 session permissions to exact `HeadObject`, `GetObject`, `ListObjectsV2` and optional `PutObject` actions, excluding deletion, copy and administrative permissions. Synthetic regression and dedicated recovery contracts passed, but cannot certify a real recovered school.

A separate safe preflight was merged through PR #163 onto `main`, adding `.github/workflows/edusentia-recovery-readiness-preflight.yml`. The workflow is **read-only**, owner-authorized, and restricted to the `edusentia-platform-recovery` environment. Run operation `retain-database` first to report unresolved environment **names**; only run `restore-retained-database` once a real versioned archive has been durably captured and authenticated. The preflight cannot check provider reachability or certify a restore. Do not enable the school-facing recovery button, merge physical executor code, or expose secrets until production-derived database and R2 file restoration into a genuinely private destination passes independent acceptance.

**Current release decision: NO-GO, no verified Nipe full physical restore or independent application recovery.**

## Recovery configuration preflight #1 (December 9, 2026)

Protected manual run [#1](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48304784348) executed `retain-database` on reviewed `main`. Its actual log returned `ready:false`, `checked:10`, `mismatches:[]`, and precisely five **missing secret names**:

- `EDUSENTIA_RECOVERY_PG_KEY_HEX` (independently generated 32 random bytes, hex encoded)
- `EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX` (different independently generated 32 random bytes, hex encoded)
- `EDUSENTIA_RECOVERY_PLATFORM_URL` (direct TLS connection to the pinned source master Neon database, not a recovered target)
- `EDUSENTIA_RECOVERY_NEON_API_KEY` (Neon provider metadata read/attestation credential)
- `EDUSENTIA_RECOVERY_CF_API_TOKEN` (account-scoped Cloudflare Workers R2 Storage Read, used only for R2 bucket configuration inspection)

**Owner-only action:** Set these as secrets in GitHub Actions environment `edusentia-platform-recovery`. Do not commit, paste into chat, add them to a Nipe-only environment, or share screenshots showing values. Keep the two independent archive keys in an approved offline recovery vault so retained backups stay decryptable after a GitHub secret rotation. The five already recognized credentials and environment variables need not be recreated.

This failure is correct *fail-closed behavior*, not a failed restore. No provider connectivity, production backup, R2 file transfer, decryption, isolated target restore, or recovered application was attempted. Once the owner saves the five values, rerun `retain-database` **preflight only**, not the physical recovery job. NO-GO persists until independent physical and application acceptance evidence is provided.
