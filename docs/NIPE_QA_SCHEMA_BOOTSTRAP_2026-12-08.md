# Nipe International School: isolated QA schema bootstrap

**Status:** Code reviewed and synthetic-unit-tested, but **NOT run against Neon**. Production and real Nipe encrypted archives were not modified or read. This milestone prepares a schema-only destination; it does not constitute a successful disaster-recovery restore.

## Exact permitted boundary

| Role | Database | Project | Branch |
|---|---|---|---|
| Read-only schema template | `edusentia_tenant_template` | `damp-bird-25634962` | `br-withered-mode-bezu6i5q` |
| Schema-only write destination | `edusentia_nipe_disaster_recovery_20261207` | `damp-bird-25634962` | `br-withered-mode-bezu6i5q` |

Both connections must use QA-only host `ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech`, port 5432, `sslmode=require`, and channel binding. The script rejects other database names, production hosts, URL redirects and unknown connection URL parameters. It never receives the production database URL.

## Preconditions

1. The owner has confirmed the archive is independently stored and its SHA-256 matches the original downloaded ZIP.
2. Existing protected QA Neon recovery branch is verified in Neon as separate from production. The destination currently has 0 application tables and must remain empty for this operation.
3. A separate **operator-controlled, non-public runtime** must hold **only** two restricted QA PostgreSQL connection URLs in `NIPE_QA_TEMPLATE_URL` (read the template schema) and `NIPE_QA_RECOVERY_URL` (write solely to the named empty recovery database). Do not place URLs in chat, files, CI logs or issue comments; do not copy production secrets.
4. PostgreSQL 17-compatible `pg_dump` and `psql` are installed in the operator runtime. `pg_dump` must not be older than the PostgreSQL server major version.
5. The exact template's schema version and completeness must be reviewed. The QA synthetic database previously had 291 tables versus production Nipe's 289, with two additional QA-only tables and matching column signatures for their 289 shared tables. **This does not prove that `edusentia_tenant_template` contains the correct 7.4.0 schema.**

## Proposed commands (run only in a protected QA-only operator session)

```
node scripts/nipe-recovery-schema-bootstrap.mjs --preflight
```

By default, this performs read-only catalog counts, returning non-sensitive table numbers. It refuses a nonempty destination. After a reviewed dry run and a separate, explicit QA-only authorization, the operator may set all three additional variables:

- `NIPE_QA_SCHEMA_CONFIRM=APPLY-SCHEMA-ONLY-TO-NIPE-QA`
- `NIPE_QA_TARGET_PROJECT=damp-bird-25634962`
- `NIPE_QA_TARGET_BRANCH=br-withered-mode-bezu6i5q`

Then execute:

```
node scripts/nipe-recovery-schema-bootstrap.mjs --apply-schema-only
```

The script pipes `pg_dump --schema-only --no-owner --no-privileges` from the QA-only template to `psql --single-transaction --set=ON_ERROR_STOP=1` on the dedicated empty QA destination. It checks that the resulting table count matches the QA template. This only copies schema definitions and has **no** Nipe record import, R2 mutation, account initialization, secret export or production write capability.

## Follow-on gates (NOT provided by this schema-only operation)

- Confirm full 7.4.0 table/function/index/policy/privilege compatibility, including 64 backed-up table arrays and separately inventoried authentication identities. Count parity alone is insufficient.
- Design and approve a secure executor that decrypts the **existing encrypted ZIP** only inside an authorized key-holding environment; no plaintext password or `BACKUP_ENCRYPTION_KEY` to GitHub, chat, logs or untrusted third-party services.
- Import the complete protected database payload to QA only, preserving verified historical audit and recovery records with immutable provenance. Normal in-place school restore handles 54 operational tables, not the 64 exported tables.
- Restore 93 protected objects to a quarantined, independent R2 recovery location with path scoping and checksum matching. No overwrite of production R2.
- Run authorization/RLS, foreign-key, row-count/hash, identity and storage verification. Measure RPO/RTO and repeat the test from the original archive before signing off.

**Release status remains NO-GO** for declaring a complete isolated disaster recovery. The script is intentionally restricted to a safe intermediate engineering step.
