# QA restricted database credentials and tenant-template status | 2026-12-09

## Verified evidence

- Protected [GitHub Actions run #14](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48339781229) successfully installed the positively attested QA **master** `DATABASE_URL` on staging version `db2b86f2-659b-4879-b847-6081bce38cd5`, deployed at 100%. Cloudflare staging R2, sender, Turnstile and disabled checkout flags were preserved.
- The QA Neon source is project `damp-bird-25634962`, branch `br-cool-sun-be6i7z3v`, master database `edusentia`, direct host `ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech`.
- Independent read-only Neon SQL on December 9 confirmed that `edusentia_provisioner_login` is a login and has `CREATEDB`, but is not superuser, cannot create roles and does not bypass RLS. `edusentia_worker_login` cannot create databases, create roles or bypass RLS.
- QA catalogue contains `edusentia_tenant_template`, owned by `edusentia_provisioner`, with `datallowconn=false` and no active template sessions. The QA tenant-control table contains no Nipe school, and there are no QA applicant accounts or school registrations.
- QA master has renewal migrations `0025l` and `0025m`. Restricted Worker role has SELECT on the renewal proposals, no direct INSERT/UPDATE/DELETE/TRUNCATE and EXECUTE on the four approved renewal RPCs.
- **Important:** The QA tenant template is locked and approximately 25.8 MB, but its *contents and migration certification were not authenticated*. The previously recorded failed `pgcrypto` installation and later ownership changes cannot be reconciled by catalogue evidence alone. Do not represent this as certified or create a school database from it without independent installer/release evidence.

## Safe next step implemented in this PR

This PR adds a **new read-only, manual GitHub Actions workflow** `qa-restricted-credentials-readonly.yml`:

1. Owner `owusuduahephraim1` manually dispatches only from `main` using input `ATTEST_ONLY_NO_WRITES`, with protected environment `teacher-library-staging`.
2. The workflow reads the *serving* staging Worker metadata through Cloudflare GET only. It reports whether `PROVISIONER_DATABASE_URL` and `LICENSE_RENEWAL_DATABASE_URL` exist as encrypted bindings. Binding name/type alone **cannot** prove the stored secret's Neon target.
3. For positive **source-credential** proof, it requires private protected GitHub environment secrets `TEACHER_STAGING_PROVISIONER_NEON_URL` and `LICENSE_RENEWAL_STAGING_NEON_URL`. It refuses missing values and any wrong role, host, database, TLS, pooler, production or cloned-data endpoint.
4. Using SELECT-only SQL through those private connections, it verifies the exact QA project and branch via Neon server settings, real authenticated roles and least-privilege policies. It checks the QA template lock and ownership, plus four renewal RPCs and migrations.
5. It reports a *source-credentials* result, explicitly withholding confirmation of the deployed Cloudflare **opaque encrypted** provisioner/renewal secret values, template-content certification, and all applicant/commercial GO decisions.

The protected URL must never be printed in Actions logs, issued into chat, embedded in screenshots, committed to repository source, or copied into unprotected variables. Create these protected secrets only from the trusted QA Neon **direct** connection UI, with role `edusentia_provisioner_login` for the provisioner and role `edusentia_worker_login` for renewal, both database `edusentia` and `sslmode=require`.

If an environment secret is not configured, the protected job fails with a **missing-secret name only**. If a Cloudflare binding is absent or points to unknown credentials, a separate reviewed, staging-only candidate version and binding preservation review is required before it can be treated as installed. Do not rewrite both bindings blindly or substitute the QA owner credential.

## Explicitly excluded and release decision

This PR **does not** modify Worker source, configuration, staging/production secrets, Neon schema or data. It does not unlock/drop/recreate/certify the tenant template, register or verify an applicant, send email, deploy, create a Paystack charge, activate a licence or touch Nipe production.

No production deployment should be triggered by merging: merge only as an approved workflow/tooling-only change, using a skip-CI title to prevent unrelated Pages deployments.

**Applicant Gate A: NO-GO. Commercial Gate B: NO-GO.** Before applicant registration, require exact encrypted serving-target attestation for every database-bearing secret and authentic template runtime/RPC certification, followed by bounded email retry and real controlled inbox E2E. Full independent disaster recovery remains owner-deferred, existing backups preserved.
