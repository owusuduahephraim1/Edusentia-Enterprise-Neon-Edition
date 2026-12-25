# Nipe International School: actual encrypted R2 recovery copy receipt

**Verified:** 7 December 2026, 15:32:45 UTC.
**Run:** https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47854034766
**Evidence artifact:** https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47854034766/artifacts/16075826169
**Exact tested commit:** 53c8df7edb786a36ef6372204aea6004b2321093
**Scope:** Private ciphertext replica ONLY. NO student plaintext export, tenant SQL writes, production Worker publication, live payment operation, or school restore.

## Provider-backed acceptance: PASS, ciphertext copy only

- Existing Cloudflare account retained. Original source bucket: edusentia-enterprise-neon.
- Private same-account recovery bucket: edusentia-nipe-disaster-recovery.
- Tenant: NIS-000001. Source is the latest completed encrypted full backup dated 2026-12-06T16:15:45.646Z, id ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96.
- Source package contained 93 encrypted storage attachments plus one encrypted database, one encrypted manifest and one index: **96 archive keys** in total.
- Actual complete ciphertext archive size: **167,510,516 bytes**.
- Pre-copy live Cloudflare+Neon attestation: 96 source / 0 destination. Backup identity, expiry and manifest paths matched the master and isolated Nipe tenant read-only metadata.
- Controlled copy read each source ciphertext file, wrote it to the uniquely scoped initially empty recovery prefix, and independently GET-read it from the recovery bucket; full SHA-256 byte comparison succeeded for every object.
- Post-copy provider list: **96 source / 96 recovery objects**. Source count and total ciphertext bytes unchanged; destination count and size matched. The post-copy evidence gate passed exact backup UUID, 96 object counts, full archive bytes and a successful ciphertext-copy digest.
- The sanitized GitHub Actions evidence artifact contains the before/after inventories and ciphertext receipt. No underlying backup key, Worker encryption secret, database URL, Cloudflare token or student record was uploaded in the artifact.
- Ephemeral runner selection file removed. Synthetic test object was deleted. All one-time workflow steps passed.
- GitHub Actions used EXISTING CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and NEON_DATABASE_URL; no extra Cloudflare account, paid browser automation, or new provider secret was required.

## Important limitation: NOT an immutable account-independent disaster backup

Cloudflare's REST bearer Object Upload API ignored the If-None-Match conditional header during actual synthetic testing (second conditional PUT returned HTTP 200 rather than 412). The initial workflow correctly aborted; the approved fallback used an empty, exact backup-specific private prefix, checked for existing objects before each write, then read back checksums after upload. **This does not prove provider-atomic immutability and is not a substitute for bucket-lock retention.** No external concurrent writes to that recovery prefix were authorized. The two buckets still share a Cloudflare account and account-level risks.

## Remaining mandatory recovery release controls: NOT PASS

1. Nipe's production latest backup still has verification_status=not_tested, verification_checked_at=NULL and offsite_copied_at=NULL. There is no completed successful recovery_test_run on that latest backup and one existing recovery test remains processing. These fields were intentionally NOT changed or certified by the R2 copy.
2. An actual, authenticated decrypt-and-restore of the SAME encrypted Nipe archive into a fresh, isolated Neon database plus private R2 namespace is still required. Validate table counts, tenant identity, 93 original storage checksums, ten protected privacy/audit table categories, identity rules, and representative authenticated workflows. Document elapsed restore time and recovery point.
3. PR #141's staged backup verification and durable scheduler needs real full-size Worker CPU/memory, two-stage scheduling, failed/retry acceptance, protected R2 namespace cutover and rollback proof. It remains a draft and unmerged.
4. Final owner-reviewed production deployment, email configuration and verified PAYSTACK LIVE transactions remain separately blocked. Merchant orders/events and enabled prices remain zero in the read-only 2026-12-07 15:33 UTC master audit.

**Decision:** Nipe encrypted ciphertext is now copied, read back and independently inventoried in the SAME Cloudflare account. Do not describe this as a fully recoverable isolated disaster restore or full production launch approval.
