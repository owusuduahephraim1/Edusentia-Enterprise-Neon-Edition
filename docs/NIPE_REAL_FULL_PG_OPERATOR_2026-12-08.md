# Nipe International School: Private full PostgreSQL snapshot operator checklist

**Status:** reviewed engineering runbook, **NOT** a complete disaster-recovery certificate. The December 8, 2026 NISB2 ZIP is verified (65 datasets, 1,964 rows, 95 protected-file inventory entries), but it is a portable **subset**, not a complete database snapshot. This procedure addresses PostgreSQL data only; Cloudflare R2 and application recovery require separate acceptance.

## Ownership and execution environment

- **Assistant:** implements, reviews and tests the guarded backup/restore code; independently checks production Neon's public metadata, branch isolation and authorized recovery progress.
- **Nipe account owner:** performs local operations requiring the direct production database URL, encryption key or privately held R2 credentials. **Never share these secrets in chat, a GitHub issue, a workflow log, source code or screenshots.**
- **Source:** Nipe existing Neon project `calm-grass-25059501`, primary branch `br-billowing-sun-b5jctvmk`, database `edusentia_nis_000001`, direct PostgreSQL endpoint, role `edusentia_runtime`.
- **Approved recovery destination:** *separate* protected child branch `br-morning-block-b5d9nn4y`, database `edusentia_nis_real_recovery_20261208`, restricted role `nipe_isolated_restore_20261208`. As independently checked, this target initially has zero application tables and the restricted role cannot connect to the copied primary Nipe database.
- **Cloudflare protected storage:** original live bucket remains untouched; distinct private recovery bucket `edusentia-nipe-real-recovery-20261208` was verified as created (GitHub workflow run #1).

## Stage A: Preflight, no secrets or network connections

Download a **fresh ZIP of branch `design/nipe-production-real-restore-acceptance-20261208`** from [draft PR #155](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/155). Do not use an earlier extracted recovery folder; the new scripts were added after the earlier ZIP.

Open PowerShell from the new extracted repository folder and run:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy RemoteSigned -Force
$env:Path += ";C:\Program Files\PostgreSQL\17\bin"
.\scripts\nipe-real-production-recovery-windows.ps1 -Action Preflight
```

Successful output includes `NIS_REAL_RECOVERY_OPERATOR_PREFLIGHT_PASSED`; it verifies Node.js 22+ and compatible PostgreSQL 17 `psql`, `pg_dump` and `pg_restore` clients. This command does not contact Neon or Cloudflare, access a backup, request credentials, or modify data. **Report only the result string or sanitized error code**.

## Stage B: A new full production database snapshot, owner-private and read-only

**Do not run until the source identity and archive safety checks have passed and the owner is prepared to store the new secret key securely.** The export launcher explicitly pins the source endpoint, branch, database and role and refuses any password in visible command arguments.

Prepare:
- A trusted Windows workstation with sufficient free disk space, outside the Git checkout and untrusted cloud-sync paths.
- An existing private output directory, for example `D:\SchoolRecovery\Nipe\`, with access restricted to the owner.
- A unique **32-byte cryptographically secure random encryption key**, represented by exactly 64 hexadecimal characters. Keep the original key in an offline secure password manager or separate protected medium. Losing this key makes the snapshot unrecoverable. **Do not paste the key into chat or take screenshots of it.**
- The direct, non-pooled **Neon production read-authorized** connection URL. It must point only to the pinned Nipe production endpoint and database with `sslmode=require`.
- A chosen low-write activity window. The PostgreSQL export uses a consistent database transaction, but the R2 ZIP and full PG dump do **not** create a common atomic snapshot of both services. Record the independent recovery points and reconcile cross-system references during acceptance.

Run from the fresh extracted branch folder:

```powershell
.\scripts\nipe-real-production-recovery-windows.ps1 -Action ExportFullDatabase
```

The launcher requests the output path and exact approval phrase, then hides the database URL and encryption key input. It uses `pg_dump -Fc --serializable-deferrable` without running a destructive query. The `NIPG01` artifact is encrypted with AES-256-GCM; the streaming seal is **not published** unless `pg_dump` exits successfully. The output must pass authenticated reread before a non-secret `.metadata.json` report is produced.

**Never upload the `.nipg` file, direct database URL or key into GitHub or this chat.** The archive contains private school data, authentication records and potentially credential/MFA material. Only report the **encrypted archive SHA-256, the successful authenticated-export status and a non-secret timestamp**.

## Stage C: Verify the new archive before any restore

```powershell
.\scripts\nipe-real-production-recovery-windows.ps1 -Action VerifyFullDatabaseArchive
```

This rechecks AES-GCM authentication without writing a database. The next **additional** safety gate in PR #155 checks the decrypted `pg_restore --list` TOC against the independently captured 274-table, nine-schema Nipe catalogue and PostgreSQL 17 format, with no database connection. If a new schema was deployed since the catalogue snapshot, **stop and refresh the audited source inventory**; do not simply lower the expected table count.

## Stage D: Physical isolated recovery, do not start without a reviewed go decision

The owner-private **RestoreIsolatedDatabaseOnly** action requires a separate scoped recovery role URL and exact typed confirmation; it checks the target is empty, verifies the archive digest and TOC, then invokes `pg_restore --single-transaction --exit-on-error` **only against the protected recovery database**. After import it invalidates sessions and login challenges inside isolation and verifies the expected database-table inventory. Never use `edusentia_nis_000001` as a destination, and never click the live application's destructive **Restore backup** button for testing.

**Limitations:** `--no-owner --no-acl` intentionally prevents restoring original role ownership and grants into the isolated database. Real application authorization/permissions and security-definer function ownership must be assessed before any later operational cutover. A successful isolated database import alone is not a functioning restored school.

## Stage E: Still mandatory for a full disaster-recovery certificate

1. Complete R2 protected-file restore **into the separately private recovery-only bucket**, using separately scoped credentials, independent SHA-256 and byte-count readbacks and the actual verified December 8 encrypted backup source.
2. Reconcile database object metadata, tenant ownership, identities, credential recovery, MFA, finance, audit trail, teacher/staff/student records and application document references.
3. Run an isolated read-only school application with **payments, webhooks, notification sending, SMS/email, scheduled jobs and live integrations disabled**. Check representative workflows and confirm that live sessions are invalidated.
4. Compare RTO/RPO, protected-file checksums and actual school records against the agreed source points and record independent signed evidence. The label `real_restore_e2e_passed` must remain false until all tests succeed.
5. Account for Neon recovery branch/compute storage charges, and perform a separately approved disposal of the isolated clone only after sign-off.

**Current go/no-go:** full-system production restoration **NO-GO**. The next owner interaction is Stage A only; do not run production export until its preflight and snapshot safety review are complete.
