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

The script first verifies a complete successful `pg_dump --schema-only --no-owner --no-privileges` export in bounded private memory (64 MiB maximum), before opening a destination write connection. It then applies the schema with `psql --single-transaction --file=- --set=ON_ERROR_STOP=1`, preceded in the same transaction by an exact-database identity and empty-target guard. A partial/failed dump cannot initialize a partial QA schema. PostgreSQL 17 requires `--file=-` (not unqualified stdin) for `--single-transaction` to wrap the input correctly. It checks that the resulting table count matches the QA template. This only copies schema definitions and has **no** Nipe record import, R2 mutation, account initialization, secret export or production write capability.

## Follow-on gates (NOT provided by this schema-only operation)

- Confirm full 7.4.0 table/function/index/policy/privilege compatibility, including 64 backed-up table arrays and separately inventoried authentication identities. Count parity alone is insufficient.
- Design and approve a secure executor that decrypts the **existing encrypted ZIP** only inside an authorized key-holding environment; no plaintext password or `BACKUP_ENCRYPTION_KEY` to GitHub, chat, logs or untrusted third-party services.
- Import the complete protected database payload to QA only, preserving verified historical audit and recovery records with immutable provenance. Normal in-place school restore handles 54 operational tables, not the 64 exported tables.
- Restore 93 protected objects to a quarantined, independent R2 recovery location with path scoping and checksum matching. No overwrite of production R2.
- Run authorization/RLS, foreign-key, row-count/hash, identity and storage verification. Measure RPO/RTO and repeat the test from the original archive before signing off.

**Release status remains NO-GO** for declaring a complete isolated disaster recovery. The script is intentionally restricted to a safe intermediate engineering step.

## Read-only preflight checkpoint (8 December 2026)

- Three GitHub workflows passed on the draft pull request: Nipe synthetic contract, Worker Quality Gate and Teacher Library validation.
- Protected QA recovery branch exists, QA destination confirmed empty.
- Connection to `edusentia_tenant_template` was **unavailable** to the connected Neon tools (`missing authentication credentials: required password`). Do not reset credentials or modify permissions to bypass this restriction. A real schema preflight has **NOT passed**.
- Readable QA synthetic database `edusentia_qa_000001` contains all 289 production table definitions, with two additional QA-specific tables. Its `public` schema includes two deliberate differences: an `interrupted` recovery status in `recovery_test_runs_status_check`, and an idempotent `backup_worker_recovery_test_complete` function. This **does not certify the intended template** or allow silently switching the bootstrap source.
- The source database must be verified independently for complete schema version `7.4.0`, expected functions/policies/grants and compatibility before any QA schema write.
- Application-level backup validation passed, but no actual database restoration has occurred.


## Recovery template access investigation, 8 December 2026 (read-only)

- Both QA parent and isolated recovery branch show `edusentia_tenant_template` with `datallowconn=false` and owner `edusentia_provisioner`. This intentionally prevents connecting and cannot be remedied by merely selecting a different username. The previously documented 6 December failed installation is **historical evidence**, not a current certification of the locked database. A successfully certified template can also be locked.
- **Do not unlock, reset, delete, clone or bypass** the template as a workaround. The current `--preflight` and `--apply-schema-only` bootstrap remain blocked until their source is deliberately redesigned and reviewed.
- The existing separate synthetic QA database `edusentia_qa_000001` was evaluated through read-only catalogue queries. It exposes **291** application tables, runtime schema `0020`, compatibility schema `0048`, and all **64** backup table definitions. Its schema column fingerprint is `a5eb6c07c78f238070b56aa919fbab5d`.
- Across **289** production/shared tables, column definitions matched. The QA source has two additional tables: `public.backup_recovery_reconciliation_events` and `public.backup_verification_jobs`. Two shared recovery-history objects intentionally differ from production: `public.recovery_test_runs_status_check` and `public.backup_worker_recovery_test_complete(...)`. Review this delta before any schema substitution.
- `scripts/nipe-qa-schema-candidate.mjs` is a **pure, catalogue-metadata-only acceptance guard** with six synthetic regression tests. It rejects mismatched source identity, a changed template quarantine, nonempty/unprotected target, schema fingerprint drift, missing backup definitions and unexpected objects. Its positive result **does not authorize switching the bootstrap source or importing records**.
- **Next prerequisite:** design and explicitly review an alternate QA synthetic `pg_dump --schema-only` source path with exact roles/privilege boundaries and the known recovery schema exceptions. Do not adapt the original `edusentia_tenant_template` connection by enabling its connection flag.
- No school archive, plaintext secret, live student records, production database write, QA schema install or R2 mutation was performed in this investigation.


## QA synthetic schema source: standalone guarded implementation

The original command remains **blocked** because the named tenant template is connection-locked. Do not enable connections to it or replace `NIPE_QA_TEMPLATE_URL` with another database. For an expressly reviewed alternative, use the separate script `scripts/nipe-qa-synthetic-schema-bootstrap.mjs`. It does not connect to the template.

**Read-only catalogue evidence (December 8):**
- Exact permitted source: `edusentia_qa_000001`, project `damp-bird-25634962`, protected recovery branch `br-withered-mode-bezu6i5q`.
- Source: 291 application tables; 64 exported backup table definitions present; fingerprint `a5eb6c07c78f238070b56aa919fbab5d`; release versions tenant runtime `0020` and compatibility `0048`.
- QA source has two extra recovery-specific tables beyond the 289 production application tables. The previously observed recovery-history constraint and function differences are still subject to acceptance review.
- Target: `edusentia_nipe_disaster_recovery_20261207`, same protected QA branch, **zero application tables**.
- Existing template remains `datallowconn=false`, owner `edusentia_provisioner`. Neither source review nor schema-only installation should change it.

**Execution protections:** the implementation accepts only the two exact QA database names and pinned direct QA host, requires `sslmode=require`, refuses unexpected URL arguments and production host, validates fresh catalogue values, rejects a nonempty target, and exports only schema via `pg_dump --schema-only --no-owner --no-privileges`. It waits for an entire successful bounded export before connecting to the destination. The schema and a **postflight exact-count and fingerprint assertion** are applied in one `psql --single-transaction --file=-` transaction; a mismatch raises an exception and rolls back. This uses no student data, passwords from school archives, R2 objects or Cloudflare secrets.

In a **private operator-controlled environment only**, after separately provisioning scoped QA-only Postgres connections as `NIPE_QA_SYNTHETIC_SOURCE_URL` (readable source) and `NIPE_QA_RECOVERY_URL` (empty destination), run the **read-only** command:

```sh
node scripts/nipe-qa-synthetic-schema-bootstrap.mjs --preflight
```

That preflight does not write. It does not certify role grants, RLS behavior, content or a full recovery. A schema-only installation is **not yet authorized or executed**. If a separate owner decision explicitly approves this exact QA-only schema installation, supply all of the following **only in the private runtime**, never in chat or CI:

- `NIPE_QA_SCHEMA_CONFIRM=APPLY-SCHEMA-ONLY-TO-NIPE-QA`
- `NIPE_QA_SYNTHETIC_SOURCE_CONFIRM=USE-REVIEWED-QA-SYNTHETIC-SCHEMA`
- `NIPE_QA_TARGET_PROJECT=damp-bird-25634962`
- `NIPE_QA_TARGET_BRANCH=br-withered-mode-bezu6i5q`
- `NIPE_QA_TARGET_PROTECTED_ATTESTATION=PROTECTED-QA-BRANCH-VERIFIED`, but **only after re-reading current Neon branch protection**.

Then the approved operator may run `node scripts/nipe-qa-synthetic-schema-bootstrap.mjs --apply-qa-synthetic-schema-only`. This command must not be executed automatically in CI or against any public URL.

**Scope limitations:** the script pins a prior read-only production/QA column-inventory comparison but does not re-query production at runtime. The branch-protection flag is an operator attestation, not an API-backed proof. `--no-privileges` intentionally omits grants; source role ownership, RLS grants, security-definer execution and function behavior need separate certification before a school archive is imported. The 291-table QA schema is not identical to the 289-table production schema. An authenticated end-to-end restore of the actual Nipe archive is still a separate, unimplemented phase.

**Never merge PR #154 to the production release solely because synthetic tests pass.**


## QA schema-only import failed and rolled back (8 December 2026)

A Windows operator ran the owner-authorized schema-only import against the protected QA recovery destination. The local launcher returned **`NIPE_QA_SYNTHETIC_BOOTSTRAP_REFUSED: QA_SCHEMA_APPLY_FAILED`** and exit code 1. The failure occurred after export and during `psql` schema application. The exact PostgreSQL error/SQLSTATE cannot be recovered from that invocation because the previous script intentionally discarded `psql` stderr.

**Independent read-only Neon investigation after the error:**

- `edusentia_nipe_disaster_recovery_20261207` had **0 committed application tables**, 0 application functions, 0 additional application schemas, and **no active psql sessions**. The transaction rolled back.
- The branch `br-withered-mode-bezu6i5q` remained protected and ready.
- The QA source `edusentia_qa_000001` had the same role roster, 291 application tables, 858 custom SQL functions, 1,614 constraints, 183 application triggers, 181 policies, and `pgcrypto`, `citext`, and `btree_gist` extensions, which a complete schema-only export needs to recreate. Those counts are **not proof of the failing statement**.
- The Neon log API returned no relevant PostgreSQL errors for this attempt. It would be unsafe to guess whether a dependency, privilege, sequence, constraint, function, or postflight validation caused the failure.

**Diagnostic correction in draft PR #154 only:** `psql` schema-import commands now request `VERBOSITY=sqlstate`, and the launcher’s underlying Node helper returns the latest five-character SQLSTATE as `QA_SCHEMA_APPLY_FAILED_SQLSTATE_XXXXX` on failure. It never prints the original stderr, query text, database password, encryption secret, or school records. The schema-only, exact QA-target, atomic transaction and authorization restrictions remain unchanged.

**Operator instruction:** Do not retry the unchanged local ZIP. First obtain the updated recovery branch, confirm the latest synthetic CI is green, and repeat the *read-only* preflight before a separately authorized schema-only diagnostic retry. If a write attempt is approved again, the operator must use the same exact QA destination and full typed confirmations. Capture only the **SQLSTATE code** and sanitized terminal status; never share the source/destination connection URLs. If another import fails, **stop** and use that code to design the specific correction rather than repeating the same installation.

**Updated diagnostic behavior:** the local command now emits only fixed markers \`NIPE_QA_PHASE: SCHEMA_EXPORT_STARTED\`, \`SCHEMA_EXPORT_VERIFIED_IMPORT_STARTED\`, \`SCHEMA_IMPORT_TRANSACTION_COMPLETE\`, and \`SCHEMA_POSTFLIGHT_VERIFIED\`. Those markers contain no passwords or SQL. The operator should capture the single sanitized SQLSTATE if it fails and should never retry a failed install blindly. **The currently extracted older ZIP does not contain this update**. Obtain a fresh copy of the specific draft recovery branch before running another installation.

**Release and disaster-recovery status remain NO-GO.** This does not certify a recovered database or restored archive. No production changes were made.


## Confirmed QA schema fingerprint bug: SQLSTATE P0001 (8 December 2026)

The diagnostic Windows retry reached `NIPE_QA_PHASE: SCHEMA_EXPORT_VERIFIED_IMPORT_STARTED` but terminated with `QA_SCHEMA_APPLY_FAILED_SQLSTATE_P0001`. Subsequent independent read-only Neon checks found **0** committed application tables, **0** application functions and **0** active `psql` sessions in `edusentia_nipe_disaster_recovery_20261207`. The single transaction rolled back.

**Reproducible root-cause evidence from the identical 291-table QA source catalogue (read-only only):**

| Session search_path | Calculated `format_type()`-based fingerprint |
| --- | --- |
| `public` | `a5eb6c07c78f238070b56aa919fbab5d` (expected) |
| Empty (`''`) | `f705f29f7eaf46818f46a6fb1715cb0a` (mismatch) |

The schema exporter deliberately clears `search_path`. The appended postflight `DO` block previously invoked `format_type(atttypid,atttypmod)` without restoring its `public` baseline. `format_type()` renders unqualified or schema-qualified user-defined type names depending on `search_path`. The pinned fingerprint therefore changed even when the underlying catalogue did not. The unqualified fingerprint check then raised the generic PL/pgSQL `P0001` error and rolled back the entire installation. This is a specifically **reproduced postflight fingerprint defect**, not evidence of corrupted production records. Other unrelated `P0001` throw sites theoretically exist, so the corrected code retains distinct guard codes if a further failure arises.

**Corrective code (draft PR #154, not merged/deployed):** before calculating the in-transaction postflight fingerprint, the `DO` block now executes `PERFORM pg_catalog.set_config('search_path','public',true);` so the source and destination fingerprint calculations use the same name-resolution settings. Its exception codes are now `PZ101` (wrong recovery database) and `PZ102` (table-count/fingerprint mismatch). A synthetic regression test verifies the normalization precedes the fingerprint calculation and records the two independently observed fingerprints.

**Safety constraints:** only the named protected QA recovery database may receive schema definitions; the source remains the separate synthetic QA database; no actual school archive, authentication secrets or production R2 objects are involved. Before the next operator-run QA schema-only installation, confirm latest CI checks pass, download the **updated recovery branch** (the existing Windows folder is stale), rerun a read-only preflight, and verify target is still empty. Never merge this draft PR as a substitute for complete recovery acceptance. If any further SQLSTATE occurs, stop without retrying.
