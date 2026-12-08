# Centralized multi-tenant recovery: security and release contract

**Status: Foundation implemented. Full disaster recovery: NO-GO, NOT CERTIFIED.**
This proposal supersedes the *approach* of Nipe-specific credentials in Draft PR #155, without merging or replacing that Nipe work.

## Shared service model
- Edusentia already provides each tenant's manual encrypted ZIP backup and plan-gated schedule, routed to its own database and R2 tenant prefix. Those portable ZIPs are **not** full PostgreSQL, finance, audit and authentication restoration archives.
- One platform-controlled recovery broker serves **all** schools. School admins log in with MFA. The server binds their authenticated tenant UUID, tenant code and derived database route against `platform.tenant_control` before any job.
- School identity is **not** authorization by itself. Clients cannot select a different tenant, database, R2 bucket, file prefix, or Neon branch. The authorization check uses registry `status=active`, `database_state=isolated_ready` and `database_name=edusentia_<normalized-code>`.
- The R2 credential broker holds **two platform parent access key IDs**, with separate source and destination bucket scopes, plus a privileged Cloudflare API token. For each verified tenant run it mints two short-lived Cloudflare R2 S3 sessions (900 seconds) restricted to `tenants/<uuid>/` with source `object-read-only` and recovery `object-read-write`. It returns the session token only to the trusted executor, never to schools. Reference: https://developers.cloudflare.com/r2/api/s3/temporary-credentials/
- One separate private platform recovery bucket serves all tenants, with strict per-tenant prefixes. Its name must be configured, not inferred from the Nipe-only bucket. A destination tenant prefix must be empty for a new restore. In the **separate** recovery bucket, original keys are preserved so recovered `storage.object_metadata` references still work.
- Physical file copy reads the **restored** tenant database inventory; it rejects unknown categories, foreign UUID prefixes and unsafe paths, checks every file size, and verifies each restored object by SHA-256 readback. No production R2 write is permitted.

## Current code
- `worker/src/tenant-recovery-service.ts`: MFA + authoritative platform registry binding and fail-closed backend status/start action.
- `scripts/tenant-recovery-scope.mjs`: reusable validated school/database/R2 inventory policy.
- `scripts/tenant-recovery-r2-credentials.mjs`: broker for temporary, prefix-scoped R2 sessions.
- `scripts/tenant-recovery-r2-copy.mjs`: physically copies/checks scoped files **only after** a complete isolated database restore is already confirmed.
- `frontend/parity-enterprise-workspaces.js`: separate universal **Test Restore Safely** panel, disabled until the entire executor is ready.
- `tests/tenant-recovery-multitenant.test.mjs`: two-school synthetic isolation and fail-closed checks.

## Disabled-by-default launch controls
The Worker does not permit recovery dispatch until **all** server-only values exist:
`EDUSENTIA_MULTITENANT_RECOVERY_READY=true`, `EDUSENTIA_MULTITENANT_RECOVERY_APPROVED=true`, and a protected `EDUSENTIA_MULTITENANT_RECOVERY_DISPATCH_TOKEN`.
**DO NOT set these values yet.** The named generic workflow/executor is not deployed and the end-to-end physical PostgreSQL restore, isolated application testing, finance/audit acceptance and signed RTO/RPO evidence are not complete.

## One-time infrastructure for ALL schools, not one setup per tenant
- A private, distinct `EDUSENTIA_RECOVERY_TARGET_BUCKET` and a source `EDUSENTIA_RECOVERY_SOURCE_BUCKET`.
- Protected central-server configuration for `EDUSENTIA_RECOVERY_CF_ACCOUNT_ID`, `EDUSENTIA_RECOVERY_CF_API_TOKEN`, `EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID`, `EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID`; actual parent R2 secrets remain only in platform secret management. The existing Nipe bucket-metadata verification token must **not** be treated as a parent access key.
- Generic PostgreSQL full-export service with a least-privilege source read account, an isolated **tenant-only** recovery database created for each run, verified export/import, protected object restore, an isolated application binding, and independent acceptance. A Neon branch clone containing **other tenants** does not by itself meet tenant-only isolation.
- Physical test first with Nipe, then a second independent test school (synthetic if no second school is enrolled). Require manual release approval before enabling the protected recovery runner.

**Never merge or enable this as a fully functional disaster-recovery release on the strength of synthetic code tests alone.** Existing live Restore Backup still has its own risks and must not be used to validate this new isolated service. No new school administrator should ever manually create its own Cloudflare R2 token or database password for normal backup/restore.
