# Nipe encrypted copy, same-account recovery bucket
Prepared 7 December 2026. Status: CODE REVIEW ONLY; live transfer and independent Neon restore NOT performed. Production NO-GO.

## Existing environment
Cloudflare account: existing owner account, no second account required.
Production R2 source: edusentia-enterprise-neon.
Owner-created private recovery destination: edusentia-nipe-disaster-recovery.
Production Nipe Neon database: edusentia_nis_000001.
Latest completed full encrypted backup: 2026-12-06 16:15:45 UTC.
Backup UUID: ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96.
Encrypted storage inventory: 93 complete objects, plus encrypted database, encrypted manifest and index, 96 archive keys expected.
Recorded verification: not_tested. No offsite timestamp. Latest recovery attempt unfinished.
Storage byte accounting differs: storage_bytes 167369898; sum of encrypted storage object sizes 167372967. Use actual R2 list/size to verify full archive bytes.

## Required protected credentials, never post secrets
Create GitHub environment named nipe-recovery-copy, preferably with authorized approver protection.
Five environment secrets are required:
1. CF_R2_ACCOUNT_ID: the account ID in the existing Cloudflare account.
2. CF_R2_SOURCE_ACCESS_KEY_ID and CF_R2_SOURCE_SECRET_ACCESS_KEY: R2 object READ token restricted solely to the production source bucket.
3. CF_R2_RECOVERY_ACCESS_KEY_ID and CF_R2_RECOVERY_SECRET_ACCESS_KEY: R2 object READ & WRITE token restricted solely to the recovery destination bucket.

Create bucket-scoped credentials in Cloudflare R2 / Manage R2 API Tokens. Never share their raw values in chat, issue comments or code.

## One-time execution
Review and merge the isolated backup-copy PR first. Its workflow file must exist on the default branch to be manually dispatched. This workflow does not deploy the production Worker.
Temporarily enable repository variable NIPE_R2_RECOVERY_COPY_APPROVED=true.
Dispatch the manual job from GitHub Actions with the exact current Nipe tenant UUID, completed backup UUID, backup_key and current encrypted storage inventory count. The Dec 6 backup has 93 encrypted storage object records. Re-read the latest backup; do not assume the Dec 6 backup remains the latest in future.
The copy program is restricted to the exact same-account buckets and tenant-specific encrypted backup prefix. It checks for three required archive components and exact count, copies using rclone --immutable, then fully reads both ciphertext copies using rclone check --download --one-way. It cannot decrypt a student's content, modify the original bucket, or change Neon school tables.
Review the GitHub Actions artifact containing the limited receipt; immediately reset NIPE_R2_RECOVERY_COPY_APPROVED=false. Do not assert a successful copy if the run is skipped or failed.

## Subsequent independent recovery proof
This ciphertext copy is NOT a full restore certificate. Use safeguarded decryption keys, authenticate the source manifest, import database content into a fresh isolated recovery Neon database, verify 93 storage object checksums and restored access to required data, reconcile privacy/audit tables, test representative school APIs and UI, record measured RPO/RTO, and obtain signed operator approval. Production restore endpoint remains fail-closed. Never set offsite_copied_at or verification_status merely because a workflow exists.

## Same-account residual risk
The second bucket is protected against a subset of source-bucket failures, not full Cloudflare account compromise, closure or outage. Consider bucket-lock retention only after approving student-data retention/deletion policy. Do not auto-delete source data.

## External execution limitation
The cloud browser automation wallet was insufficient, and the coding connector cannot generate scoped R2 API credentials or populate GitHub environment secrets. No actual R2 remote copy or restoration was executed in this change. No live school rows, production Worker flags, billing state or source objects were changed.
