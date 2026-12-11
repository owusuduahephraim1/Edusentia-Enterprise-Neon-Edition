# Applicant self-service: protected synthetic staging readiness

**Prepared:** 11 December 2026. **Release state:** Source-only, read-only verification, **NOT** applicant activation.

## Why this exists

Owner-approved read-only production preflight #8 passed on commit `9b378c5`. PR #237 was merged into `main` as `7c467f3`, preserving recovery for the single pending legacy Frihands Educational Complex school registration. The generic production Worker deployment deliberately refuses unrelated permanent student-alias release changes. Do not change or bypass that gate to release applicant code.

A separate staging readiness action now verifies the isolated QA target before any real email or registration attempt. This is a *precondition*, not an end-to-end onboarding test.

## Workflow

`.github/workflows/applicant-staging-owner-readiness.yml` provides:

1. PR-only deterministic owner-scope, credential-origin, branch-isolation and fail-closed tests without external provider calls.
2. On `main`, an explicit owner-only `workflow_dispatch` action `READ_ONLY_APPLICANT_STAGING`, using the existing protected `teacher-library-staging` GitHub environment.
3. Read-only Cloudflare staging Worker binding names, types and safe public flags, with deployment before/after identity checks. Requires applicant login to remain disabled and Paystack Live disabled.
4. Restricted QA credential checks and PostgreSQL `default_transaction_read_only=on` against the synthetic Neon project `damp-bird-25634962`, primary `qa-main` branch `br-cool-sun-be6i7z3v`. Requires installed applicant migrations and zero QA registrations/applicant accounts, with no non-QA tenant code.
5. Redacted results only, never database URLs, private credentials, tokens, applicant email addresses, full provider JSON or records.

## Operator instructions

Open Actions > **Applicant Self-Service Owner Staging Read-only Readiness**, select `main`, action `READ_ONLY_APPLICANT_STAGING`, then approve the `teacher-library-staging` environment if GitHub requests it. Only the repository owner may dispatch the protected job. Record the run URL and summary. Never copy secret values into job inputs, code, issues or chat.

No additional Cloudflare Worker, Pages project, R2 bucket, paid service or Neon branch is created. This workflow runs no deployment, migration, POST, email, school registration, production Worker or Paystack action.

## What remains before an actual applicant QA email

Even a passing readiness job cannot reveal the value behind the current staging Worker's write-only `DATABASE_URL` secret or attest its exact Neon target. Independently prove the serving staging database binding and ensure it is synthetic-only before enabling an applicant route or creating an account.

Prepare a separately owner-protected synthetic E2E run: controlled real Resend recipient on an approved test inbox, staging-domain single-use token (30 minutes), valid Cloudflare Turnstile test, password setup, replay refusal, applicant-only session, logout, resend limits, denial/cancellation, owner MFA review, Basic/JHS and SHS provisioned test tenants, and negative paid-only access checks. Never return email tokens in API or workflow logs.

The existing Frihands application remains pending and must be claimed from its saved contact email only after approved production activation. Do not create another real application or change the existing Nipe account. Keep applicant and commercial production feature switches disabled until the dedicated release gates and actual acceptance results pass. Independent full disaster recovery enhancement remains owner-deferred; preserve existing operational backups and all mandatory privacy/security protections.

**No-GO:** This readiness workflow does not grant approval to deploy applicant code, flip `SCHOOL_APPLICANT_LOGIN_ENABLED` or `SCHOOL_ACCESS_GATE_ENABLED`, enable public checkout, collect new live payment, or provision a school.
