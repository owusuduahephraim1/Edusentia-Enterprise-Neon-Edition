# Nipe full PostgreSQL backup source capability audit, 10 December 2026
**Release decision:** no physical export or restore, no Paystack payment. This security assessment uses read-only PostgreSQL catalog queries, the immutable GitHub repository and the Supabase reference read-only.

## Exact verified live Nipe source
- Neon project `calm-grass-25059501`, branch `br-billowing-sun-b5jctvmk`, database `edusentia_nis_000001`, 289 application physical tables in 11 schemas.
- Of those tables, 235 enable row-level security and 152 FORCE it. There are 32 PostgreSQL sequences. Direct SQL confirmed the configured `neon.branch_id` has `postmaster` context and configuration-file origin.
- Production `edusentia_runtime` can log in, has `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, replication, and DML on 289/289 tables; it can write sequences and create schema objects. **Never reuse this credential for backup.**
- Existing `edusentia_nipe_backup_reader` is `NOLOGIN`, without `BYPASSRLS`, and has table SELECT on 289/289 and sequence SELECT on 32/32, zero direct table DML, no sequence write privileges, but **44 executable SECURITY DEFINER functions**. Its effective privilege surface is not proved read-only against indirect side effects, and 20 key forced-RLS public tables lack backup-reader-specific usable SELECT policies. It is **not** an acceptable `pg_dump` source. The attempted dedicated `nipe_backup_readonly` creation via the Neon scoped read-only API returned **permission denied; nothing changed**.
- Source application runtime has 63 other connectable databases, reflecting a shared production cluster. A future separate login cannot be assumed confined to Nipe merely because its connection URL points at one school database. Scope outside the Nipe DB must also be checked.

## Why a normal SELECT-only credential cannot certify complete PostgreSQL recovery
By default `pg_dump` sets `row_security=off` to ensure every row is exported; PostgreSQL reports an error if a role cannot bypass row security. This is explicitly documented at https://www.postgresql.org/docs/17/app-pgdump.html. Running `pg_dump --enable-row-security` instead is **not** an acceptable replacement for a lossless whole-school disaster recovery because RLS can omit school rows. A strictly controlled source role must have full data visibility without any effective direct or indirect write path, including SECURITY DEFINER execution. Neon-hosted read-only compute or a separately reviewed protected snapshot export might offer an alternative; neither has been executed or certified.

## New fail-closed acceptance contract
`scripts/nipe-pg-dump-source-privilege-audit.mjs` checks the actual PostgreSQL login and session user, server-configured branch identity, table/RLS and sequence coverage, restricted role attributes and membership, direct DML/DDL capabilities, callable SECURITY DEFINER surface, and cross-database connectivity. It runs only constant read-only `pg_catalog` SQL, limits execution time and output, and does not log PostgreSQL passwords. It refuses incomplete or overprivileged sources and never asserts physical restoration.

Its no-secret contract tests are in `tests/nipe-pg-dump-source-privilege-audit.test.mjs` and the separate `nipe-pg-dump-source-privilege-contract.yml` workflow. The main-branch utility is independent of the large unmerged [draft PR #155](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/155). The draft full recovery runner and its standalone encrypted archive export **also invoke** this gate before any production data export.

Read-only Supabase reference inspection confirms backup/restore functions exist in the former Nipe Supabase implementation. Its `SECURITY DEFINER` RPCs remain reference functionality; no Supabase data or role was modified, and the editions remain separate.

## Remaining gates and hard release boundary
1. Independently issue a strictly scoped, full-data-readable backup source or obtain a protected provider-attested isolated snapshot/export mechanism. Verify actual semantics, credential isolation and RLS source coverage without weakening live policies.
2. Run the main and draft source security tests, then execute a genuine verified whole-PostgreSQL encrypted `pg_dump` and physically restore all 289 tables into the isolated protected target. Restore and read back original private R2 objects. The existing cloned Neon snapshot is **not** an independent physical restore.
3. Prove genuine Paystack-signed `charge.success` delivery against the serving Worker while checkout is disabled, with the matching active Live signing secret and authenticated provider verification. The protected no-charge GET-only Live preflight passed [attempt 2](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48625093730).
4. Recheck 72-hour backup freshness, reviewer protections, original Worker rollback SHA and controlled billing-only release. Only then authorize a one-school GH₵2.00 payment separately.

**At this checkpoint:** no source backup credential accepted, no real restore, no Worker billing promotion, no payment, no Nipe licence change, no student-alias release. **PAYMENT HOLD.**
