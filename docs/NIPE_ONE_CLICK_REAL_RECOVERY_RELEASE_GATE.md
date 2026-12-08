# Nipe International School: one-click genuine isolated restore release gate

**Status:** Code delivered in Draft PR #155. Real full-school recovery is **NOT certified** and this pull request must not be deployed until all gates below have been physically passed.

## User experience after activation

A System Administrator signs in with MFA, chooses **Test Restore Safely**, and receives a recovery job. The browser does **not** ask for the PostgreSQL URL, R2 access key, backup encryption key, Cloudflare token, or GitHub credential. The tenant code identifies the school; normal MFA and tenant authorization prevent cross-school access.

The backend dispatches one fixed `workflow_dispatch` target in the protected repository. Only the dedicated, private `nipe-recovery` runner with environment `nipe-production-recovery` may perform the encrypted production snapshot, isolated PostgreSQL restore, and independent protected R2 copy/readback. Source database and source R2 writes are forbidden. The workflow is not triggered by untrusted PRs, pushes, or schedules.

## Mandatory one-time infrastructure setup

**This setup is not complete and must never be faked by setting a readiness flag.** The trusted infrastructure owner must privately provision:

- An isolated, encrypted-disk **self-hosted Linux recovery runner** with labels `self-hosted,linux,x64,nipe-recovery`, Node.js 22+, PostgreSQL 17 clients, and a private absolute output directory.
- GitHub protected environment `nipe-production-recovery` with least-privilege environment secrets: `NIS_NEON_API_KEY`, `NIS_PRODUCTION_SOURCE_URL`, `NIS_ISOLATED_DATABASE_URL`, `NIS_FULL_PG_KEY_HEX`, `NIS_CLOUDFLARE_ACCOUNT_ID`, `NIS_CLOUDFLARE_API_TOKEN`, `NIS_R2_SOURCE_ACCESS_KEY_ID`, `NIS_R2_SOURCE_SECRET_ACCESS_KEY`, `NIS_R2_TARGET_ACCESS_KEY_ID`, `NIS_R2_TARGET_SECRET_ACCESS_KEY`; environment variable `NIS_RECOVERY_PRIVATE_DIR`.
- R2 source credentials with **read-only** access to the live Nipe bucket and separate destination credentials scoped to the private recovery-only bucket, neither credential in browser, Git history, or untrusted logs.
- A server-side Worker secret `NIS_RECOVERY_WORKFLOW_DISPATCH_TOKEN` for the *single fixed workflow dispatch*. Set `NIS_REAL_RECOVERY_EXECUTOR_READY=true` only once the complete real infrastructure preflight and security review have passed.
- An isolated application deployment bound **only** to the restored Neon database and private R2 bucket, with external payment, webhook, email, SMS, schedules, and live integrations disabled.

No school administrator is asked to type any of these secrets in the application, chat, or command line during normal use.

## Single-run physical recovery, fail closed

The protected run uses `scripts/nipe-all-in-one-genuine-isolated-recovery.mjs` and refuses every operation if a provider identity, source/target connection, private bucket proof, or S3 credential is wrong.

1. Verify the Nipe production branch and the distinct protected recovery branch with **Neon provider API**. Check direct PostgreSQL source/target identities.
2. Verify both Cloudflare R2 buckets exist, the recovery bucket has neither public managed nor custom domains, and the recovery prefix is empty.
3. Capture a new encrypted **full PostgreSQL** production snapshot; authenticate it and compare its encrypted SHA-256.
4. Physically restore the authenticated PostgreSQL archive into the empty protected recovery database; verify 274 physical table definitions and invalidate restored sessions/challenges.
5. Read the recovered database's authoritative active protected-file metadata; copy those actual production files into the distinct private recovery R2 bucket and read each object back for byte-count and SHA-256 verification.
6. Preserve isolated evidence. A partial failure is a hard **NO-GO**. There is no in-place live restore or silent cross-system rollback.

## Further mandatory acceptance, not claimed by a successful runner

The real recovery workflow currently returns *physical database and R2 restoration with application validation pending*, not a full-school certificate. Before release approval, independently verify: school and staff identity/MFA, students, teaching workflows, report and certificate generation, finance ledger and balances, audit trail, document linkage, isolation of notifications/payments, and actual RTO/RPO. Preserve a signed independent acceptance record. No code-only, synthetic, or provider-native branch snapshot result may be substituted for that evidence.

**Current evidence:** A real Neon-native snapshot of the Nipe production database was restored to a separate temporary branch and its nine-schema/274-table inventory matched. That test did not exercise this new full PostgreSQL archive, R2 restoration, or the isolated application. The temporary snapshot test endpoint was disabled after inspection.

**Do not merge/deploy PR #155 or click the existing destructive live Restore button while these acceptance conditions are incomplete.** The assistant cannot privately create or disclose credentials, provision the owner's runner, or perform Cloudflare operations through an unavailable account connection.
