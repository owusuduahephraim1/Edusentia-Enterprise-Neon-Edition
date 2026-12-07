# Nipe same-account Cloudflare R2 encrypted backup recovery implementation

**Updated:** 7 December 2026, 15:33 UTC. **Status:** Actual ciphertext copy PASS; independent Neon disaster restore NOT CERTIFIED; commercial production expansion NO-GO.

## Owner requirements, preserved
- Only the EXISTING Cloudflare account; private separate recovery bucket in that same account.
- Reuse existing GitHub Actions secrets and CI infrastructure.
- No paid browser automation, separate Cloudflare accounts or new S3 credentials.
- Never share raw tokens, passwords or backup encryption material in logs, source, chat or screenshots.
- No production school SQL writes, production Worker code deploys or live payment activation during archive copying.

## Actual provider-backed transfer evidence
The latest completed encrypted Nipe backup from 6 December 2026 at 16:15:45 UTC, UUID ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96, was copied from source bucket edusentia-enterprise-neon to private recovery bucket edusentia-nipe-disaster-recovery via protected GitHub Actions using existing CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and NEON_DATABASE_URL.

[Run #47854034766](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47854034766) PASSED. Total encrypted archive: **96 R2 files (93 storage objects + encrypted database + encrypted manifest + index), 167,510,516 bytes**. Pre-transfer source 96/destination 0; every copied ciphertext object's full GET readback SHA-256 comparison passed; post-transfer source 96/destination 96 with matching object total and byte count. Sanitized [evidence artifact](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47854034766/artifacts/16075826169) was saved. No source mutation, Nipe database writes, student plaintext reading or production Worker deployment. Full itemized evidence is in docs/NIPE_R2_CIPHERTEXT_COPY_VERIFIED_2026-12-07.md.

Cloudflare's REST bearer Object Upload endpoint did NOT enforce If-None-Match during a protected synthetic probe, so this copy is **not** an atomic WORM/immutable-write proof. It used a uniquely scoped, initially empty backup prefix, immediate per-key preflight, checksum-verified remote readback and no other authorized writer. Further bucket lock/retention must follow approved school data-retention rules. Same-account risk is explicitly retained.

## What has NOT yet passed
1. Actual Nipe AES-GCM authenticated archive decryption and isolated Neon+R2 restoration, with rows, protected ten-table audit/privacy inventory, original file checksum checks and working school role/API tests.
2. Production latest backup DB verification: verification_status remains not_tested; offsite_copied_at remains null; one latest-backup recovery attempt remains processing. Do NOT fabricate or manually mark these as passed. The R2 copy receipt is external proof of matching encrypted bytes, not database restoration.
3. Deployment and acceptance of PR #141's staged verification journal and actual 167 MB Cloudflare Worker CPU/memory proof, safe versioned R2 storage namespace CAS/rollback, multi-school 72-hour verification and audited recovery reconciliation.
4. Final exact-commit owner-approved protected merge, school operational role-based acceptance, real transactional email and verified Paystack LIVE merchant/settlement/refund evidence.

## Operational follow-up
Review draft [PR #144](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/144) as an engineering-only change; its one-time completed workflow cannot be mistaken for a permanent automatically scheduled backup system. Continue only through protected recovery gates. Keep public registrations and PAYSTACK LIVE disabled until independently verified and authorized.

**Technical distinction:** separate bucket = separately readable ciphertext copy; same account = shared account-failure domain; authenticated isolated restore = still unproven.
