# Staging Neon Database Isolation | 2026-12-06

**Decision:** Public negative-isolation probe **PASS**, exact target binding **NOT YET ATTESTED**. New-school registration and Paystack Live remain **NO-GO**.

## Observed, independently checked

- Existing production Neon project: `calm-grass-25059501`, production school code `NIS-000001` (Nipe International School).
- Dedicated synthetic QA Neon project: `damp-bird-25634962`, branch `qa-main` (`br-cool-sun-be6i7z3v`), database `edusentia`, QA-only synthetic tenant `QA_EDUSENTIA_BILLING`; this tenant code is deliberately not valid for the generic public ABC-123456 school resolver.
- Independently retrieved QA **read/write** host from Neon project metadata: `ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech`, role `edusentia_worker_login` exists as a login role. Neon QA authenticated role was checked for EXECUTE permission on `platform.resolve_public_school(text)`.
- Production Neon endpoints reside on the `c-7.us-east-2.aws.neon.tech` proxy host, distinct from the QA `c-9` endpoint.
- Privileged read-only SQL: `platform.resolve_public_school('NIS-000001')` returns a single production school in the production database and zero in QA.
- Public deployed staging Worker `https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev` responded HTTP 200 on `/api/health` with database/R2 healthy and staging product version. Protected Teacher Library endpoint returned 401 anonymously.
- Read-only staging versus production public school resolver, **GitHub PR #134 CI**, on 2026-12-06: **staging `NIS-000001` -> HTTP 404 `school_not_found`**, production `NIS-000001` -> HTTP 200 matching code. No raw school details were emitted.

This strongly supports that the staging Worker does **not** route public school lookup to the Nipe production master. The test cannot distinguish the *intended QA database* from any other database that also excludes Nipe. **No fully verified exact target binding yet.**

## Owner-only exact connection attestation (secret never shared)

1. In Neon Console, select **Edusentia-Paystack-Synthetic-QA** (`damp-bird-25634962`) and its **qa-main** branch. Confirm read/write compute hostname matches `ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech` and database `edusentia`. For Worker application access, prefer the existing restricted `edusentia_worker_login` role, subject to verified grants.
2. In Cloudflare account **Workers & Pages**, choose **`edusentia-enterprise-neon-api-staging`**, not `edusentia-enterprise-neon-api`. Under **Settings -> Variables and secrets**, check that `DATABASE_URL` exists and is configured as a **Secret**. Cloudflare's secret value is write-only; a value displayed as encrypted cannot, by itself, prove which Neon project it points at.
3. Compare the original staging connection's **host, branch, database and username privately** against the QA-only metadata. **Do not copy the URI, password, token, or connection secret into GitHub, chat, screenshots, logs or issues.** If the original secret is unavailable or its host cannot be confirmed, replace only the **staging Worker's** `DATABASE_URL` with a newly obtained connection string from that specific QA Neon branch and restricted login. Double-check the worker and URL scope before saving. This will deploy a new *staging Worker* version, so use an authorized staging maintenance window. **Never paste any production `c-7` endpoint into staging.**
4. The staging Worker may also hold `LICENSE_RENEWAL_DATABASE_URL` and `PROVISIONER_DATABASE_URL`. Audit every database-bearing staging secret independently and require QA-only endpoint/branch with least privilege; never assume `DATABASE_URL` alone covers all network paths. Do not overwrite these with the application login role without first checking their separate role permissions.
5. Confirm the new staging version reports **Ready** and repeat the exact credential-free public probe; verify health 200, anonymized access 401, staging school lookup 404, production control lookup 200.
6. Record owner attestation (date, matching QA **host and branch**, secret *name* only, staging Worker version, role name and reviewer), **never** the connection password or full URI. The next stage, synthetic applicant E2E, additionally requires resolving the durable email delivery/retry issue (#130), verifying the staging Pages domain and MFA/Turnstile settings, and approved synthetic-only data lifecycle.

## Current release boundaries

- [PR #131](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/131): staging Resend `EMAIL_FROM` Wrangler sync, protected Worker release gated.
- [PR #132](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/132): bounded resend after 24h, protected Worker release gated.
- [Issue #130](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/130): provider delivery persistence/outbox acceptance remains unresolved.
- Production `SCHOOL_APPLICANT_LOGIN_ENABLED` remains disabled, `SCHOOL_ACCESS_GATE_ENABLED=false`, `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`.
- **Do not merge a staging Wrangler/Worker change that invokes protected production publication without the separately approved release authorization and fresh backup/recovery evidence.** PR #134 adds only a credential-free read-only probe, tests and documentation.
