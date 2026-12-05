# Edusentia Paystack synthetic-only Neon QA setup

## Current verified state, December 4, 2026

This section **supersedes the older setup/history entries below**. The isolated tenant installation and admin-only bootstrap are complete. The QA school is active and ready for authentication testing, but its licence remains `pending_activation`; there is one `qa.admin@example.test` Administrator with mandatory MFA, **zero Teachers, pupils and payment orders**. The Administrator's authenticator enrollment and authenticated sign-in have not yet run.

The owner confirmed `PAYSTACK_QA_IDENTITIES_PR_ENABLED=false`. The protected `teacher-library-staging` environment's Neon worker/auditor credentials, Cloudflare credentials, session pepper and QA host variables passed a read-only GitHub Actions preflight. A future one-time staging deployment uses **only** `PAYSTACK_STAGING_API_PR_ENABLED=true` to update the isolated Worker with licence restrictions. It does not need Teacher credentials and **must not enable Paystack checkout**.

The staging-only licence gate was committed to PR #115, but it is **not yet deployed**. Manual Administrator MFA enrollment, a protected MFA acceptance test, and the complete sandbox payment/licence code lifecycle remain outstanding. For current steps use `docs/PAYSTACK_QA_ADMIN_MFA_STAGING_RUNBOOK.md`. Do not follow historical instructions below to re-bootstrap school or Teacher accounts.


## Verified isolated Neon environment (December 4, 2026)

- Neon project: **Edusentia-Paystack-Synthetic-QA** (ID: \`damp-bird-25634962\`).
- Branch: **qa-main** (\`br-cool-sun-be6i7z3v\`).
- Direct, non-pooled host: **ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech**.
- Region: AWS US East 2, PostgreSQL 17, autoscaling 0.25 CU minimum/maximum and auto-suspend after 300 seconds.
- Master database: **edusentia**, 31 verified migrations through \`0025g_platform_subscription_billing\`.
- Synthetic school database: **edusentia_qa_000001**, initial 15 migrations and tenant runtime parity \`0020\` installed. The full certified reference/operational tenant compatibility install is still **pending**.
- **Current isolated QA master:** 33 migrations, one pending synthetic school registry, zero authenticated users, login routes or billing orders. All six plan prices and two proposed add-ons remain disabled.
- QA tenant: exactly **one labeled synthetic school** (`QA_EDUSENTIA_BILLING`), zero users, students, pupil records and profiles; verified against Neon after the certified installation.
- Restricted service login: \`edusentia_worker_login\`, separately password-managed by Neon, never use the owner role as the Worker.
- Read-only QA auditor: \`edusentia_qa_auditor\`, password-managed by Neon; no write access and BYPASSRLS strictly within the clean QA project, for data-absence audits. The existing separate staging host/role checks are unchanged.

**Important:** No production branch, production school databases or real learner records were copied into this project.

## Required action to finish certified tenant schema

Create or open the protected GitHub Actions environment named \`paystack-qa-bootstrap\`. Configure this environment secret:

\`PAYSTACK_QA_OWNER_DATABASE_URL\`

Use Neon Console > the **Edusentia-Paystack-Synthetic-QA** project > Connect, choose the \`edusentia_owner\` role and \`edusentia\` database, and **turn OFF connection pooling**. The URL must use HTTPS-independent Postgres TLS (\`sslmode=require\` or \`verify-full\`) and the direct host above.

Do not send this connection string or any password into chat, source control, or an issue. Use the GitHub secret form directly.

In the GitHub repository's Actions **Variables** add \`PAYSTACK_QA_BOOTSTRAP_PR_ENABLED=true\` only for the supervised bootstrap run. The PR workflow \`.github/workflows/paystack-qa-tenant-bootstrap.yml\` then:
1. Verifies the exact nonproduction host, owner, TLS, database and zero production/QA user records.
2. Applies the official repository's certified tenant reference and operational compatibility SQL to the pre-created QA tenant database, without creating, cloning or dropping any production database.
3. Rechecks empty identities, pupils and records.
4. Fails closed if the source or database identity differs.

Set \`PAYSTACK_QA_BOOTSTRAP_PR_ENABLED=false\` immediately after the successful run. **Completed:** the protected workflow passed. Turn `PAYSTACK_QA_BOOTSTRAP_PR_ENABLED` back to `false` now to prevent further automatic bootstrap attempts.

## After QA schema certification: protected Cloudflare staging access

Under GitHub environment \`teacher-library-staging\`, configure two **direct, non-pooled** Neon URLs belonging only to the new QA project:

- \`TEACHER_STAGING_WORKER_NEON_URL\`: choose role \`edusentia_worker_login\`, database \`edusentia\`.
- \`TEACHER_STAGING_ADMIN_NEON_URL\`: choose role \`edusentia_qa_auditor\`, database \`edusentia\`. This role is for read-only data audits, not app writes.

Required additional staging secrets:
- \`TEACHER_STAGING_SESSION_PEPPER\`: a random, unique, 32+ character **QA-only** value.
- \`TEACHER_STAGING_QA_TEACHER_EMAIL\` and \`TEACHER_STAGING_QA_TEACHER_PASSWORD\`: credentials for a synthetic QA teacher **after** that identity has been created. Never use a production login.

Required non-secret GitHub variables:
- \`TEACHER_STAGING_NEON_HOST=ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech\`
- \`TEACHER_STAGING_QA_TENANT_CODE=QA_EDUSENTIA_BILLING\` (subject to synthetic tenant provisioning)
- \`TEACHER_STAGING_TENANT_DB=edusentia_qa_000001\`

Cloudflare staging Pages, R2, and the API Worker are now deployed and verified; the Worker has disabled payment collection and no synthetic account credentials yet.

Once all credentials, synthetic identity, clean-data quarantine and object-storage checks are satisfied, the existing staging Worker workflow can be explicitly enabled using the repository variable \`PAYSTACK_STAGING_PR_ENABLED=true\`. Until then leave it unset/false.

Paystack staging Worker secrets \`PAYSTACK_SECRET_KEY\` (\`sk_test_\`) and \`PAYSTACK_WEBHOOK_SECRET\` (\`whsec_\`) must be configured through a separate protected Worker secret release. Never put them in Pages, browser JavaScript, Git commits or unprotected workflow logs. Set \`PAYSTACK_MODE=test\` and \`BILLING_CHECKOUT_ENABLED=true\` **only after** signed webhook validation and final isolated acceptance are ready.

## Security/launch gates still pending

- Full certified synthetic tenant schema: **COMPLETED, 135 migrations and final checks passed.**
- A synthetic school, MFA-protected admin and teacher identity.
- Staging Cloudflare Worker (not production Worker).
- Signed Paystack test webhook receipt and provider reconciliation.
- One-time activation code delivery and redemption in the synthetic school.
- Operational refund/dispute controls.
- Explicit production release approval.

The validated GH₵1.00 Paystack test transaction proves merchant sandbox access, **not** Edusentia's end-to-end payment authorization.



## Live protected staging connection verification
Both environment secrets were configured by the owner inside GitHub environment `teacher-library-staging` and independently checked in protected GitHub Actions run [47403175612](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47403175612). The read-only test logged PASS for both:
- `TEACHER_STAGING_WORKER_NEON_URL`: login `edusentia_worker_login`.
- `TEACHER_STAGING_ADMIN_NEON_URL`: login `edusentia_qa_auditor`.

Each connected directly to the approved Neon QA host, authenticated using PostgreSQL TLS, resolved the correct master database, and (for the auditor) verified the synthetic tenant. No password values were printed and no database writes occurred.

Remaining `teacher-library-staging` environment configuration:
- Secret `TEACHER_STAGING_SESSION_PEPPER`: new QA-only random secret (at least 32 characters).
- Secret `TEACHER_STAGING_QA_TEACHER_EMAIL`: synthetic account under `@example.test` or `@example.invalid` once provisioned.
- Secret `TEACHER_STAGING_QA_TEACHER_PASSWORD`: strong credential matching that account, not an arbitrary placeholder.
- Variable `TEACHER_STAGING_NEON_HOST=ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech`.
- Variable `TEACHER_STAGING_QA_TENANT_CODE=QA_EDUSENTIA_BILLING`.
- Variable `TEACHER_STAGING_TENANT_DB=edusentia_qa_000001`.

At this checkpoint the QA master has no login directory/membership for a synthetic teacher; merely inserting an email and password into GitHub secrets will **not** create an account. The school/teacher identity and an assigned class/subject must be provisioned using an auditable, protected synthetic-only QA process. Keep `PAYSTACK_STAGING_PR_ENABLED=false` until this is complete.

The dedicated staging Pages project, R2 bucket, and Worker now exist. All billing flags remain disabled. Live Paystack payment collection remains disabled.


## Dedicated Cloudflare staging API deployment (2026-12-04)
- The approved, isolated staging Worker **was deployed successfully** in [GitHub Actions run 47405364161](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47405364161).
- Worker endpoint: https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev
- QA-only Neon Worker and auditor secrets were independently authenticated; all eight synthetic-data quarantine checks passed before deployment.
- Dedicated staging R2 bucket binding was verified. Worker health reported accessible QA database and object storage.
- Black-box checks passed: anonymous Teacher Library access denied, wrong-origin mutations denied, and same-origin unauthenticated configuration changes denied.
- The staging Worker has **BILLING_CHECKOUT_ENABLED=false**, **PAYSTACK_MODE=disabled**, **PAYSTACK_LIVE_APPROVED=false**, no production crons, and no live Paystack credentials. It can provide basic unauthenticated API verification only at this stage.
- A subsequent change made future Worker deploys opt-in via `PAYSTACK_STAGING_API_PR_ENABLED=true`; default unset/false blocks redeployment on unrelated PR changes.
- **Still required:** synthetic QA teacher and administrator identities, protected test-mode Paystack Worker keys and a signed webhook, and end-to-end paid licensing acceptance. Never enable production payments based on this staging-only health check.


## Updated synthetic-only QA account gate
The master now has one synthetic `QA_EDUSENTIA_BILLING` registry entry in `provisioning` status. No real school records, logins or payment orders were added. A protected *one-time* admin/teacher provisioner is prepared but not run; see `docs/EDUSENTIA_SUBSCRIPTION_RELEASE_TRACKER.md` for the required distinct QA passwords, MFA, opt-in variable and remaining account testing.

## School-controlled Teacher account QA policy (December 4, 2026)

The QA identity bootstrap now creates **only** the MFA-required School System Administrator. No Teacher user, password, staff record, assignment, or Teacher login directory row may be inserted by bootstrap.

1. Put a strong synthetic `PAYSTACK_QA_ADMIN_PASSWORD` in the protected `paystack-qa-bootstrap` GitHub environment; `PAYSTACK_QA_OWNER_DATABASE_URL` remains protected there. Do not add or use `PAYSTACK_QA_TEACHER_PASSWORD` for this stage.
2. Explicitly opt in to the one-time admin bootstrap with `PAYSTACK_QA_IDENTITIES_PR_ENABLED=true`. After success, disable it again.
3. Complete the School Administrator's first login and mandatory MFA. Confirm school business APIs and user creation stay unavailable while paid access is not activated.
4. Validate the sandbox purchase, Paystack provider reconciliation, MFA-backed Platform Super Administrator authorization and one-time code redemption. A successful payment by itself does not unlock the school.
5. **Through the School Administrator's authenticated User Management workspace**, create a synthetic Teacher with assigned class/subject permissions using the existing `admin-user-management` operation. The School Administrator controls the Teacher's temporary credential and required password change.
6. Only now configure `TEACHER_STAGING_QA_TEACHER_EMAIL` and `TEACHER_STAGING_QA_TEACHER_PASSWORD` in protected `teacher-library-staging` secrets using the actual account created by the School Administrator. Complete Teacher login, role separation, assignment, and negative subscription tests.

Production credentials, actual school records, real pupils, operational charges, or unreviewed production changes must never be used for this QA process. No Teacher credentials are to be sent to the assistant or source control.
