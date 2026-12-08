# Nipe International School: owner login and safe Windows recovery preflight

**Checkpoint:** 8 December 2026. **Scope:** protected Neon synthetic QA only. **Status: schema import NOT executed.**

## Login 1: Neon Console (required)

Open the existing protected branch at:

https://console.neon.tech/app/projects/damp-bird-25634962/branches/br-withered-mode-bezu6i5q

Confirm these values **before** clicking Connect:

- Project: `Edusentia-Paystack-Synthetic-QA`, Neon project ID `damp-bird-25634962`.
- Branch: `recovery/nipe-owner-authorized-cleanroom-20261207`, ID `br-withered-mode-bezu6i5q`, protected.
- Direct QA host: `ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech`.
- Read-only *schema source* database: `edusentia_qa_000001`. Its synthetic records are **never** exported.
- Empty *schema destination* database: `edusentia_nipe_disaster_recovery_20261207`.

In the Neon **Connect** dialog, use the exact QA recovery branch, choose each named database and the existing QA role you are authorized to use (normally `edusentia_owner`), and ensure **Connection pooling is OFF**. Copy each **direct** PostgreSQL connection URL privately. The expected URL format is `postgresql://<role>:<private-password>@ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech:5432/<database>?sslmode=require`. **Do not paste a real URL/password anywhere in chat, GitHub, screenshots, issue comments or documentation.**

Never select `main`, `calm-grass-25059501`, `edusentia_nis_000001`, or the locked `edusentia_tenant_template`. Do not reset credentials, change role grants, enable the locked template, or create new projects.

## Login 2: GitHub (only to obtain the reviewed code)

Open draft PR:

https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/154

Download or clone **branch** `recovery/nipe-qa-schema-bootstrap-20261208` from that repository onto your trusted Windows computer. Do not use the production `main` branch; the script has not been merged.

In Windows PowerShell, within the repository root, check the installed clients:

```powershell
node --version
psql --version
```

Use Node.js 22+ and `psql` from PostgreSQL 17+ (the PostgreSQL 17+ `pg_dump` tool is required for a later, separately authorized schema-only installation). If missing, stop and install the client software from its official provider on your local computer. Do not bypass organization execution policies.

## Start only the read-only preflight

Run this from the root of the checked-out recovery branch:

```powershell
.\scripts\nipe-qa-recovery-windows.ps1
```

The launcher checks Node and psql availability, then asks twice for connection URLs. **Both prompts conceal the input**; paste the direct QA source URL at the first prompt, then the direct empty QA recovery destination URL at the second. It passes them to the Node preflight through process environment variables and clears those variables afterwards.

Expected success (aggregate data only):

```json
{
  "status": "QA_SYNTHETIC_SOURCE_PREFLIGHT_PASSED",
  "sourceTables": 291,
  "targetTables": 0,
  "schemaInstalled": false,
  "schoolDataImported": false,
  "productionTouched": false
}
```

These are expected values, **not** a claim that this private preflight has been run or passed. A mismatch must fail closed. If reporting a failure, share **only the error code** and a redacted screenshot that contains no connection URLs, passwords or student records.

## Controlled schema-only installation: not authorized by this document

The launcher also supports `-ApplySchemaOnly`, but this is a **write operation**, requires review of schema privileges and existing security-definer functions, independent live branch protection confirmation, two exact typed approvals, and a separate explicit owner decision identifying `edusentia_nipe_disaster_recovery_20261207`. Do not run it just because the preflight passed.

Neither option can restore the real encrypted ZIP, import school records, reconcile identities, overwrite production Cloudflare R2 objects, or certify full disaster recovery. The original Nipe backup and offline SHA256-confirmed copy must remain untouched. PR #154 remains a draft and must not be merged or automatically deployed.
