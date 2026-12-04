# Edusentia protected QA Administrator: staging MFA and subscription gate

**Release status:** PR #115 only. No merge, production deployment, Teacher provisioning, real payment, or active licence is authorized. This is a synthetic-only acceptance runbook, not a production setup guide.

## Verified protected prerequisites (December 4, 2026)

- Isolated Neon project `damp-bird-25634962`, QA branch `br-cool-sun-be6i7z3v`.
- Synthetic school `QA_EDUSENTIA_BILLING`: **exactly one** Administrator `qa.admin@example.test`, MFA required, one active school login route, Basic 5 and Computing reference data, **zero Teachers/students/payment orders**. Licence state: `pending_activation`.
- Protected GitHub secret `PAYSTACK_QA_ADMIN_PASSWORD` under environment `paystack-qa-bootstrap`; the one-time bootstrap variable `PAYSTACK_QA_IDENTITIES_PR_ENABLED` was returned to `false` by the owner.
- The `teacher-library-staging` environment already has QA-only direct Neon worker and read-only auditor connections, the Cloudflare staging account and API credentials, a separate staging session pepper, and the verified QA host/tenant variables.
- The **read-only** `Paystack staging readiness` action checks copied-data quarantine, one MFA-required Administrator, pending licence, and Cloudflare inventory. See `.github/workflows/paystack-staging-readiness.yml`.
- Production Wrangler `SCHOOL_ACCESS_GATE_ENABLED=false`. In the PR's staging Wrangler configuration it is `true`. All staging and production Paystack/checkout switches remain disabled. **This PR staging configuration has not yet been deployed.**
- Administrator-only staging requires **no Teacher login secrets**. School staff credentials are created after a paid licence redemption, through the School Administrator's existing MFA-protected User Management.

## Stage A: deploy the restricted QA Worker only

1. In GitHub repository **Settings → Secrets and variables → Actions → Variables**, set `PAYSTACK_STAGING_API_PR_ENABLED=true` for the protected one-time PR staging Worker deployment. Do not enable `PAYSTACK_STAGING_PR_ENABLED`, `PAYSTACK_QA_IDENTITIES_PR_ENABLED`, or any production deployment variable.
2. Trigger a new pull-request workflow check by changing only `.github/workflows/paystack-staging-api-bootstrap.yml` on PR #115. Its job must run in `teacher-library-staging` and reject any unsafe Neon host, inherited school data, R2 bucket, missing session pepper, wrong school identity, or enabled Paystack checkout.
3. Confirm `Paystack isolated staging API bootstrap (checkout disabled)` **passed**, as well as the anonymous HTTP smoke checks. Confirm the exact staging Worker URL is `https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev`.
4. Reset `PAYSTACK_STAGING_API_PR_ENABLED=false` immediately after success. The staging service remains **nonpayment**, and no academic Teacher action is permitted while the licence is pending.

## Stage B: owner-controlled MFA enrollment

1. From the dedicated staging Pages app `https://edusentia-library-staging.pages.dev`, sign in with `QA_EDUSENTIA_BILLING` and the synthetic Administrator email/password. Never use the production sign-in or a real school account.
2. Complete first-time MFA setup with an authenticator application. **The owner must securely retain the TOTP seed or recovery mechanism.** MFA setup must not be automated without an ongoing way to access that authenticator.
3. To permit subsequent protected automated verification, add the **same QA-only TOTP seed** as GitHub secret `PAYSTACK_QA_ADMIN_TOTP_SECRET` inside environment `paystack-qa-bootstrap`. Enter it in the private GitHub secret form only, never in chat, a commit, a public log, or Cloudflare Pages.
4. Check that MFA completes into an assurance-level-2 Administrator session, not an unverified session. No Teacher account may be created during pending activation.

## Stage C: opt-in authenticated negative acceptance

1. Set repository variable `PAYSTACK_QA_ADMIN_MFA_PR_ENABLED=true` only for the controlled test; the independent QA identity bootstrap variable must remain `false`.
2. Trigger the opt-in workflow `.github/workflows/paystack-qa-admin-mfa-staging-smoke.yml` by changing its path on PR #115.
3. The protected script `scripts/paystack-qa-admin-mfa-staging-smoke.mjs` uses only the exact QA Administrator, staging Worker and staging origin. It verifies password plus TOTP, session assurance level 2, `pending_activation`, and denial of both User Management and `/api/bootstrap` with `school_access_restricted`. A forged origin must also be denied. It logs out in cleanup, prints no secrets, and does not create teachers or payments.
4. Reset `PAYSTACK_QA_ADMIN_MFA_PR_ENABLED=false` after success and verify in the isolated Neon auditor that the Teacher count and payment order count remain zero.

## Release gates after Stage C

The full Paystack test webhook and provider-backed GHS amount/reference/currency reconciliation, Platform Super Administrator MFA approval, one-time authorisation code, school licence redemption, then School Administrator-created Teacher and role-based tests are **still required**. A merchant sandbox verification alone is insufficient.

**Never merge PR #115 or enable live/operational payment processing based only on staging readiness or the MFA smoke.**
