# Nipe same-account encrypted R2 recovery copy
Prepared 7 December 2026. Deployment status: code in DRAFT PR #144. Actual Nipe ciphertext transfer and isolated Neon recovery NOT executed. Production NO-GO.

## Owner requirements
- Reuse the existing Cloudflare account. Do not create or require a separate Cloudflare account.
- Do not use paid browser automation services or require their wallet/recharge.
- Do not share Cloudflare secrets, database credentials or encryption keys in issues, source, chat or logs.
- Never mutate Nipe's live Neon tenant or production R2 source in this recovery-copy job.

## Verified cloud access: no new S3 or GitHub secrets required
The existing GitHub Actions protected secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID successfully accessed both R2 bucket inventories using the official Cloudflare REST API in run #47833200182. A synthetic upload with a raw binary PUT, full GET readback, and deletion, restricted to the new recovery bucket, passed in run #47833528307. The earlier multipart form upload gave HTTP 501 and is not used. The successful raw PUT proves the existing token has the required destination write capability. The existing token is broader than strictly bucket-scoped; retain owner-only workflow approval and review its privilege scope separately.

Source R2: edusentia-enterprise-neon.
Destination R2: edusentia-nipe-disaster-recovery (private, same Cloudflare account).
Production Nipe database: edusentia_nis_000001.
Latest verified metadata only: 6 Dec 2026, 16:15:45 UTC backup ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96 with 93 encrypted storage objects. Archive also requires encrypted manifest, encrypted database and index; expected total R2 keys 96.
Database backup field storage_bytes=167369898 is NOT the same as the sum of encrypted storage object sizes. Compute actual complete archive bytes from provider listing.

## Owner-approved execution path (not yet run)
Review draft PR #144 and merge only after its security tests and branch code review pass. The new manual workflow cannot run from a feature-only workflow file until it appears on GitHub's default branch.
Configure the GitHub environment named nipe-recovery-copy with authorized reviewer protection (recommended). The workflow already accesses existing repository Cloudflare secrets. No new credentials or environment secrets are necessary.
Set repository variable NIPE_R2_RECOVERY_COPY_APPROVED=true for a bounded execution window. Launch GitHub Actions workflow Nipe encrypted same-account R2 recovery copy from main, with EXACT current completed full backup tenant UUID, backup UUID, backup_key and encrypted storage inventory count. Verify the current state against Neon immediately before execution. Do not assume the 6 Dec backup remains current.
The script scripts/nipe-r2-existing-token-copy.mjs uses ONLY encrypted ciphertext and official Cloudflare REST GET/LIST/PUT operations, fixed source/destination names, exact tenant-scoped prefix, mandatory package files, strict count, remote SHA-256 readback, no source mutation and no overwrite of different existing destination bytes. A proof JSON artifact records a digest, object totals and byte totals but no plaintext or keys.
Turn NIPE_R2_RECOVERY_COPY_APPROVED=false immediately after run; do not classify a skipped, denied or failed job as a completed backup copy.

## Distinct full-recovery certification gate
A verified ciphertext copy is not a database restore. Independently authenticate/decrypt the exact archive with protected keys, restore the tenant to a fresh access-controlled Neon recovery database with private recovery R2 namespace, reconcile operational data, tenant identity and all protected privacy/audit tables, verify all object digests, exercise authenticated workflows, record measured recovery point and elapsed restore time, and obtain signed owner/recovery custody approval. Production full-school restore remains fail-closed. Do not falsify verification_status, offsite_copied_at or recovery outcomes.

## Residual risk
Two private buckets in one Cloudflare account are isolated at bucket namespace level, NOT account independent. Account-wide compromise/suspension or provider outage affects both. Apply retention and immutable locks only after a reviewed privacy/deletion policy. Avoid deleting original data.

## Scope and blocker
The GitHub connector can commit code and inspect CI but cannot set repository variables or initiate workflow_dispatch through its available API actions. Keep the workflow owner-gated rather than inventing approvals. No new Cloudflare S3 access keys or Github environment secrets are needed for the existing-token path. No real encrypted archive objects have yet been copied and no real Nipe restoration has been performed.
