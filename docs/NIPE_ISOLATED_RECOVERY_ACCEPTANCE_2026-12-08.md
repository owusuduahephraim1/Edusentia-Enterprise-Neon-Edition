# Nipe confidential isolated disaster-recovery acceptance

**Checkpoint:** 8 December 2026. **Production status: NO_GO.**

## Owner-approved scope and boundaries

The owner authorized confidential recovery testing using the **existing** Cloudflare and Neon accounts, a protected isolated recovery environment, and real encrypted Nipe backup objects. Any production database write, production Worker deployment, live Paystack activation, applicant enablement, credential export to chat or logs, or public student data exposure remains forbidden.

## Evidence verified directly

- **Production source:** Neon project `calm-grass-25059501`, production branch `br-billowing-sun-b5jctvmk`, Nipe tenant database `edusentia_nis_000001`, production compute host `ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech`. Production tenant currently has **289 application tables** (read-only catalog count). No production data was changed.
- **Isolated recovery destination:** different Neon project `damp-bird-25634962`, protected branch `br-withered-mode-bezu6i5q` (`recovery/nipe-owner-authorized-cleanroom-20261207`), separate database `edusentia_nipe_disaster_recovery_20261207`, compute host `ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech`. Direct read-only SQL confirms **0 user/application tables** and role `edusentia_owner`. The destination is empty, NOT restored.
- **Backup object:** latest known complete full archive `ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96`, previously verified source-to-same-account-disaster-recovery R2 encrypted ciphertext copy **96/96 objects** with matching SHA256 hashes (167,510,516 bytes); this is ciphertext-copy validation only, not proof of decryption or restore. Ensure the backup still exists and has not expired before a real test.
- **Live key boundary:** production Worker holds `BACKUP_ENCRYPTION_KEY` as a protected Cloudflare secret. The connector cannot export its plaintext and **must not try**. The existing source DB SQL role exposed through the available Neon connector cannot SELECT `public.backup_exports` or `public.backup_storage_objects` (permission denied 42501). Do not elevate the role just for this read-only inspection; use a reviewed, restricted owner-authorized read path later.

## Source implementation review

This is **not a pg_dump archive**. Current Neon source `worker/src/backup-service.ts` writes:
- Format version **2**, schema version **7.4.0**.
- AES-256-GCM payloads, prefixed with ASCII `NISB2`, followed by **12-byte IV** then authenticated ciphertext. Key material is `SHA-256(BACKUP_ENCRYPTION_KEY)`.
- `full/<backup_key>/manifest.json.nisb` stores an encrypted manifest, and `full/<backup_key>/database/database.json.gz.nisb` stores a separately encrypted **gzip-compressed JSON** snapshot containing named table arrays, metadata and authentication identity metadata (without password hashes).
- R2 storage objects are separately encrypted `.nisb` files. Their original checksums, per-bucket counts and identities are recorded in the manifest.

Current `worker/src/restore-service.ts` implements an **operational, in-place tenant restore** that performs a pre-restore backup, clears operational data, repopulates tables, reconciles authentication identities and writes restored R2 objects. This MUST NOT be run against production Nipe to prove disaster recovery. It also assumes a school-admin authenticated session, an uploaded ZIP and a tenant license snapshot, none of which is the approved cleanroom restore.

## Engineering work completed here

- Added pure `scripts/nipe-isolated-recovery-contract.mjs`, no Cloudflare/Neon network methods or SQL writes. It rejects the production database host, unexpected QA project/branch/database, unprotected or nonempty cleanroom, missing TLS, alternative database names and unsafe URLs.
- Implemented **synthetic-only** encryption/decryption matching the NISB2 key derivation and AES-GCM framing, manifest identity/format checks, gzip+JSON database payload authentication, SHA256/database row counts and each separately encrypted R2 object. It fails on tampering, duplicate/path-traversal paths, checksum mismatch, wrong backup ID and unverified object inventory. It returns only aggregate counts and cannot claim a Neon restore.
- Added `.github/workflows/nipe-recovery-contract.yml` which runs only **synthetic tests without credentials**, has no Worker deploy, production DB access, actual school archive download or Cloudflare modification.

## Remaining tasks before real recovery acceptance

1. Design and review a trusted nonproduction **restore executor with sole write authority over the named protected Neon QA database**, and read-only access to the specific source encrypted backup or verified offsite copy. No ability to connect to or modify production tenant or unrelated QA databases.
2. Provide a secure decryption path where the existing Worker-held `BACKUP_ENCRYPTION_KEY` remains protected; do **not** put it into GitHub source, CI logs, chat, attachments or another cloud account. If no safe Worker-internal route exists, an owner-only protected secret provisioning decision is required **before** a real decryption attempt.
3. Initialize the dedicated empty QA database with the compatible **7.4.0 tenant schema** using a reviewed schema-only migration, explicitly scoped to `edusentia_nipe_disaster_recovery_20261207`; do not clone Nipe production into the QA branch.
4. Validate **all** encrypted objects, manifest, database row counts, individual storage checksums and tenant identity before importing any data. Use bounded streaming or batched reads, avoiding 500 MB+ Worker memory exhaustion.
5. Restore Nipe table data to the **isolated QA database only**, rebuild a separate recovery identity/role boundary, restore and checksum-verify objects to a **separate quarantined storage prefix/bucket** (never overwrite source R2), and test RLS, referential integrity and content counts.
6. Execute an independent repeat recovery from the original encrypted archive with clean rollback and measured RPO/RTO. Compare counts/inventories and record privacy-preserving evidence. Do not mark `recovery_test_runs.status='passed'` until real recovery actually succeeds.
7. Only after cleanroom recovery passes can other production gates (backup durability under load, tenant isolation, applicant emails, real Paystack settlement and exact-commit rollback acceptance) advance. No automatic live version promotion.

**Owner responsibility:** Approval of narrowly scoped protected credentials/recovery execution if GitHub/Cloudflare/Neon access cannot be safely delegated through already-connected tools. The owner does **not** need to decrypt data, download secrets or create another Cloudflare/Neon account. All remaining engineering is assigned to the assistant and protected workflows.
