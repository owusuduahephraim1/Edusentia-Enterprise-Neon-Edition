# Edusentia Paystack synthetic-only Neon QA setup

## Verified isolated Neon environment (December 4, 2026)

- Neon project: **Edusentia-Paystack-Synthetic-QA** (ID: \`damp-bird-25634962\`).
- Branch: **qa-main** (\`br-cool-sun-be6i7z3v\`).
- Direct, non-pooled host: **ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech**.
- Region: AWS US East 2, PostgreSQL 17, autoscaling 0.25 CU minimum/maximum and auto-suspend after 300 seconds.
- Master database: **edusentia**, 31 verified migrations through \`0025g_platform_subscription_billing\`.
- Synthetic school database: **edusentia_qa_000001**, initial 15 migrations and tenant runtime parity \`0020\` installed. The full certified reference/operational tenant compatibility install is still **pending**.
- Master: zero school tenants, platform administrators, auth users and billing orders. All six GHS term/year prices are configured with \`enabled=false\`.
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

The staging Cloudflare account token, account ID and R2 bucket were already confirmed to exist. Cloudflare staging Pages is deployed successfully. The staging Worker is **not** deployed yet.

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
