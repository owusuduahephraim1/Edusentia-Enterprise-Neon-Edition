# Synthetic QA template installation failure: incident and recovery gate

Date: 2026-12-06
Scope: **Edusentia-Paystack-Synthetic-QA**, project `damp-bird-25634962`, branch `qa-main` (`br-cool-sun-be6i7z3v`), database `edusentia_tenant_template`.
Status: **PARTIAL TEMPLATE, NOT CERTIFIED. DO NOT PROVISION**.

## Observed evidence

The owner-triggered [GitHub Actions run #2](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47662845699) passed the exact QA-only owner/host/schema preflight, authorized the install, and created the template database. The first migration `database/migrations/0001_platform_and_context.sql` then failed on `CREATE EXTENSION IF NOT EXISTS pgcrypto` with `permission denied to create extension "pgcrypto"`. The original installer created the template with owner `edusentia_runtime` but ran migration SQL using `edusentia_owner`. The latter lacks CREATE on that database.

Independent QA-only read-only Neon catalogue inspection confirmed:
- The database **exists** with owner `edusentia_runtime`, `datallowconn=true`.
- `edusentia_owner` does **not** have CREATE on this database.
- `pgcrypto` was not installed; application schemas and tables were not initialized.
- The staging Worker has no `PROVISIONER_DATABASE_URL`. No applicant test has been started.
- This is **not** the production project. Nipe production data must not be touched.

## Repository fix (code only)

The corrected `database/tenant-template/install.sh` creates *new* template databases under `edusentia_owner` (the authenticated migration login), then transfers database ownership to `edusentia_provisioner` only when migration/RPC certification succeeds. The exit trap attempts to lock failed template databases for all expected owner roles, including the former `edusentia_runtime` owner, and visibly reports a critical error if it cannot lock the database. Regression tests cover database ownership and fail-closed lock behavior. This change does **not** automatically repair or drop an existing template, and it should not be merged to production Worker releases inadvertently.

## Controlled recovery procedure (requires separate explicit approval)

1. **STOP:** Do not re-run the failed workflow, run `install`, add the Cloudflare provisioner secret or enable school registration. The preflight intentionally refuses any existing template.
2. Confirm target project/branch/DB, database owner, `datallowconn`, absence of user objects, extension state and any active sessions through **read-only** queries. Confirm that only `edusentia_tenant_template` is targeted; do not confuse with master `edusentia`, synthetic `edusentia_qa_000001` or any Nipe database.
3. Quarantine the incomplete QA template by setting `ALLOW_CONNECTIONS=false`, using an owner-authorized QA-only session, subject to a separate operational approval. This is a reversible security change, not proof of certification.
4. Obtain explicit, separate owner approval for **dropping only the empty, incomplete QA template** after verifying it contains no application or tenant data. Do not automatically retry installation or use force-drop; preserve a small sanitized inventory and audit record. If any unexpected objects appear, stop and reassess rather than dropping.
5. After authorized, audited QA-only cleanup and the fixed installer PR is merged, run the protected **preflight** again. It must return `QA_INSTALL_PREREQUISITES_PASSED` and confirm the template is absent.
6. Run one separately authorized QA-only `install` action, with exact secret/branch checks. Installation is successful **only if** full certified runtime 0020, compatibility 0048, RPC/access tests, owner `edusentia_provisioner` and `datallowconn=false` all pass.
7. Remove the temporary privileged GitHub environment secret `QA_TENANT_TEMPLATE_OWNER_URL` after successful QA certification. A separate staging-only `edusentia_provisioner_login` secret can be configured later, only after the template is certified.

**Never paste a full database connection string, database password, personal email or other secret into a screenshot, issue, log or chat.** No production school or Paystack Live flags should change as part of this recovery.
