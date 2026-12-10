# Nipe GH₵2 production: outstanding protected release gates

**Status: NO-GO for live collection, 10 December 2026.** This document is a handoff grounded in actual protected GitHub Actions and Neon/Cloudflare read-only verification. It does not authorize release.


## Verified Work-mode continuation, 10 December 2026, 18:59 UTC

**This updates the older lists of missing credentials below. The earlier blocked runs remain historical audit evidence, not current inventory. Live payment remains NO-GO.**

### Configuration completed in protected accounts

- Isolated Nipe restore database URL is now saved in the protected GitHub `nipe-production-recovery` environment, with `NIS_PRIVATE_DATA_PROCESSING_APPROVED=true`. The approved `br-morning-block-b5d9nn4y` recovery branch is protected; its isolated database, under the dedicated restore login, still contains zero user tables.
- Separate Cloudflare R2 source read-only and target read/write S3 credentials were installed for the correct buckets. Their four protected GitHub secret entries are present. **These credentials expire 17 December 2026.** Existing Cloudflare account secrets were preserved.
- A dedicated 256-bit NIPG full PostgreSQL archive encryption key was installed as a protected GitHub environment secret. Full archive decryption/restoration and independently tested escrow are still outstanding.
- In the protected Paystack verification environment, the owner securely installed the existing Live API and webhook secret credentials. An owner-approved GET-only run successfully authenticated the Paystack Live merchant, then stopped because the configured production webhook appears only as a **legacy all-events endpoint**, not a unique enabled modern webhook subscribing to charge.success. No transaction or genuine modern signed webhook was tested.
- Release approvals and reviewers were hardened to main-only. Nipe recovery uses the documented sole-owner dispatch/review procedure without administrator bypass; Paystack independent-review protections were restored after its one-run exception. Do not loosen these protected environments.

### Exact remaining production recovery credentials and data safeguards

1. `NIS_PRODUCTION_SOURCE_URL`: no dedicated `nipe_backup_readonly` production source login has been provisioned or demonstrated to see every required record under forced RLS while having no effective write paths. Direct inspection shows that the existing `edusentia_runtime` user has INSERT, UPDATE, DELETE, BYPASSRLS, CREATEROLE and CREATEDB privileges, and cannot serve as the backup-only credential. There are **289 physical school tables in 11 schemas**, of which **235 enable RLS and 152 force RLS**. A source-name match, plain SELECT grant or session read-only switch is insufficient.
2. `NIS_NEON_API_KEY`: no proven Viewer-only identity has been supplied for live branch protection inspection. Neon project-scoped organization keys provide Editor-level authority and must not be installed merely to make readiness green. A strictly Viewer-authorized personal identity or independently reviewed equivalent is required.

The last protected readiness execution [#48604873810](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48604873810) predates the R2 and archive-key installation; its seven missing entries are no longer the authoritative current list. No later fully passing protected recovery job has been demonstrated.

### Continuing recovery implementation and unchanged production boundary

Draft [PR #155](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/155) incorporates the current **289-table/11-schema** catalog and a new PostgreSQL server-configured `neon.branch_id` attestation. Direct Neon SELECT verified this setting on the real production and isolated recovery branches has `postmaster` context and configuration-file origin. Its new recovery gate checks both connected branches before dump, restore or R2 work. That defense in depth does **not** replace protected-branch API evidence or source privilege review. Draft-only synthetic tests have been added; CI verification is **not yet complete**, and draft PR #155 must not be merged wholesale or deployed without reviewing unrelated Worker/frontend changes.

Nipe remains on the Professional control-plane plan, with 58 active students, three withdrawn, zero billing orders/events and the GH₵2.00 Enterprise Academic Term price unchanged. A different `app.tenant_licenses` record still shows Starter; the Upgrade Plan UI was traced to `platform.tenant_control`. No entitlement has been changed. The latest NISB2 application backup completed on 8 December 2026 at 19:17 UTC and passed recorded verification; its 72-hour release-freshness gate closes **11 December 2026, 19:17 UTC**. The 98-object encrypted R2 copy remains valid ciphertext integrity evidence, not proof of physical restore.

**Release order:** finish least-privilege source export and independent provider branch verification; rerun protected readiness; complete authenticated full-PostgreSQL and isolated R2 physical restore with application-level acceptance; coordinate legacy-to-modern Paystack endpoint and serving-Worker signing cutover while checkout remains disabled; verify genuine signed delivery; refresh the time-limited backup when necessary; seek explicit owner approval for billing-only Worker promotion and, separately, exactly one owner-initiated GH₵2.00 payment. Keep student-alias activation isolated. **Payment HOLD.**

**Latest engineering evidence:** [Issue #180](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/180), particularly [Work-mode credential completion](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/180#issuecomment-7596214860) and [server-branch identity continuation](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/180#issuecomment-7597038536).

---


## Verified protections

The latest completed Nipe full encrypted NISB2 backup is from 8 December 2026. Its linked encrypted recovery rehearsal passed 65 tables, 1,964 rows and 95 protected storage attachments. The entire 98-object sealed archive, 169,543,617 bytes, was copied into the existing private same-account recovery R2 bucket and full SHA-256 readback passed in [run #48579492857](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48579492857). This establishes ciphertext integrity only, not independent physical restoration.

Nipe's Professional licence and 58 active students are unchanged; three historical students are withdrawn. Master billing orders and events remain zero, with one enabled GH₵2.00 Enterprise Academic Term price. The full Neon snapshot recovery branch matches the 289-table school database schema, including 21 finance tables, and exact counts of 30 selected finance, auth, audit and operational tables. It is not a NISB2 archive decrypt-and-import test.

The 100% original Worker rollback version is 429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8. The guarded Nipe billing-only version 18b84386-214d-4789-8a94-270116d0d7fe is staged but inactive. Production checkout remains disabled.

## Owner-only protected environment prerequisites: nipe-production-recovery

Navigate to repository Settings > Environments > nipe-production-recovery. Actual protected [run #48584968142](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48584968142) passed offline tests but failed closed because the following eight protected environment secret names were unavailable:

- NIS_PRODUCTION_SOURCE_URL: Direct Neon production source, host ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech, role nipe_backup_readonly, database edusentia_nis_000001, TLS sslmode=require; dedicated read-only source. Before provisioning this secret, independently attest effective privileges and complete dump visibility across forced-RLS tables. Do not install the write-capable application login. The draft restore executor must enforce the same identity before release.
- NIS_ISOLATED_DATABASE_URL: Dedicated isolated recovery-only role nipe_isolated_restore_20261208 on protected branch br-morning-block-b5d9nn4y, host ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech, database edusentia_nis_real_recovery_20261208, TLS sslmode=require. Target was independently verified EMPTY.
- NIS_FULL_PG_KEY_HEX: Privately generated 32 cryptographically random bytes, encoded as 64 hex characters, stored as a secret. Used only for the separate NIPG01 full PostgreSQL archive; never export or reuse the Cloudflare Worker BACKUP_ENCRYPTION_KEY.
- NIS_NEON_API_KEY: Protected, least-privilege Neon branch identity inspection credential.
- NIS_R2_SOURCE_ACCESS_KEY_ID and NIS_R2_SOURCE_SECRET_ACCESS_KEY: R2 S3 credential confined to reading the existing production R2 source bucket.
- NIS_R2_TARGET_ACCESS_KEY_ID and NIS_R2_TARGET_SECRET_ACCESS_KEY: Different R2 S3 credential confined to writing the existing private isolated recovery target bucket edusentia-nipe-real-recovery-20261208.

The protected environment already had NIS_CLOUDFLARE_ACCOUNT_ID and NIS_CLOUDFLARE_API_TOKEN present; do not unnecessarily replace them. The separately required Environment **variable** NIS_PRIVATE_DATA_PROCESSING_APPROVED was also not true. Set it true only after explicitly authorizing the restricted handling of live Nipe confidential data in the named recovery destination. Do not grant permission to write live Nipe production.

Do not paste credentials, password strings, AES keys or student data into chat, GitHub issues, repository source or workflow logs. The approved recovery-only branch, database and role must be positively rechecked before any real data moves. Passing the presence preflight alone is NOT a physical recovery certificate. A new NIPG01 full PostgreSQL dump and isolated pg_restore, all protected original R2 objects read back into quarantine, identity/session invalidation, RLS, auth/MFA, finance, audit, operations, school workflows and RPO/RTO checks remain necessary. Draft PR #155 requires careful separate review; do not merge its unrelated source changes or bypass the student-alias hold.

## Owner-only protected environment prerequisites: paystack-live-verification

Navigate to repository Settings > Environments > paystack-live-verification. Actual [run #48585018799](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48585018799) passed offline tests, then failed closed BEFORE any provider request because PAYSTACK_LIVE_PILOT_SECRET_KEY was missing.

- PAYSTACK_LIVE_PILOT_SECRET_KEY: Existing intended merchant Live backend API key beginning sk_live_; store privately as an Environment secret. Do not rotate the production account key or copy it into code/chat.
- PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET: Matching Live modern signing secret beginning whsec_, if available; must correspond to the deployed Cloudflare Worker PAYSTACK_WEBHOOK_SECRET. Its format alone does not authenticate actual signed delivery.

The protected [GET-only Live preflight](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/workflows/nipe-paystack-live-readonly-preflight.yml) tests API authentication and exactly one enabled webhook at https://api.edusentia.com/api/billing/paystack/webhook subscribed to charge.success. No customer transactions are printed and no payments initialized. Existing Cloudflare Paystack binding presence does not prove key values, merchant identity, settlement, or webhook delivery.

Once the owner provisions and approves the protected environments, the existing failed runs can be rerun through GitHub Actions without re-pasting secrets. The assistant can operate the corresponding source, tests, safe GitHub workflows and read-only verification. Only the owner can perform missing secret provisioning through the account's secure dashboard if no authorized connector with secrets-write access is available.

## Strict release order

1. Full real isolated recovery using new whole-PostgreSQL archive and protected R2 objects; never restore over live Nipe. No certification based solely on NISB2's 65 public tables or a Neon snapshot clone.
2. Fresh, verified production full-school backup and passed linked recovery rehearsal, within 72 hours at final release time. The 8 December backup's current freshness ends 11 December 2026 19:17:11 UTC.
3. No-charge Live Paystack GET auth and exact endpoint verification. Real modern signed provider webhook delivery with correct deployed signing key must be proven separately, while checkout remains disabled.
4. Exact 100% original Worker version rollback identity, reviewed billing-only version, disabled checkout and authorized isolated promotion under the protected GitHub Actions/Wrangler pipeline. No student-alias migrations or unrelated application release.
5. Only then, a single GH₵2.00 NIS-000001 Enterprise Academic Term checkout initiated by an MFA-verified owner, with fixed idempotency scope, provider verification, webhook/ledger reconciliation and manual Super Admin licence authorization. No auto-upgrade or payments for other schools.

**Final decision until all gates pass: payment HOLD.**
