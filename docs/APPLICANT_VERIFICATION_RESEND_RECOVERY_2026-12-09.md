# Applicant verification delivery failure: bounded retry and release checks

**Status:** Code-only candidate in Draft PR. Production applicant registration remains DISABLED. No real applicant email, database row or school licence was created by this change.

## Root-cause review
The existing Neon-only platform registration flow inserts a pending `platform.school_registrations` record and `platform.registration_applicant_accounts` verification hash before calling Resend. Provider failure returns an error, but the row remains. The initial count is 1. The generic `/api/public/applicant/resend` endpoint permits another attempt only after 90 seconds, with a hard limit of five. After the fifth provider failure, the old policy permanently excluded the pending account and prevented a recoverable email verification.

The preserved Supabase reference in the user's Library was checked before this fix: its `admissions_applicant_management_v1.sql` and `admissions_applicant_actions_v1.sql` implement **school-level student admissions**, not the Neon platform's new-school applicant identity and Resend verification flow. The Supabase reference is unchanged; the platforms are not conflated.

## Candidate correction
- Retains Turnstile enforcement and an atomic 90-second resend cooldown.
- Retains no more than five attempts per recovery window; after the last attempt is at least one hour old, allows one new retry and resets the counter to 1.
- Adds a same-statement pending-registration check before rotating the token.
- Maintains generic 202 responses so an email's registration status is not disclosed.
- Maintains hashed single-use 30-minute tokens and production billing/registration gates.

The synthetic regression suite exercises generated SQL, a mocked provider outage, stale concurrent updates and protected production feature flags.

## Production Resend binding audit accepted (2026-12-09)

- GitHub Actions **run #12** (`48298327492`) for `resend-undeployed-candidate-audit.yml` on `main` completed **Success**.
- Independently inspected job `verify-cloudflare-versions` log: `PASS_UNDEPLOYED_CANDIDATE`, `active_worker_email_binding_policy=protected-pair`, original Worker essential secrets present, and required `RESEND_API_KEY` / `EMAIL_FROM` secret binding types confirmed on the **serving** version.
- All existing Paystack and public onboarding release guards remained disabled; staging candidate was **not** deployed; deployment was stable before and after the audit.
- No secret values, email token, transaction references, new school registrations, or production writes were exposed or performed.
- This **closes the Cloudflare serving-version binding audit only**. It does **not** establish successful applicant-specific delivery, OTP/link redemption, isolated staging applicant workflows, or public onboarding authorization.

## Legacy registration compatibility boundary

When `SCHOOL_APPLICANT_LOGIN_ENABLED=false`, the dedicated applicant handler intentionally returns control to the pre-existing manual `/api/public/school-registration` handler in `worker/src/platform-routes.ts`. Existing school-registration intake and administrator handoff therefore remain available as designed, but **verified applicant account creation, email-link redemption, paid activation, and unsupervised new-school onboarding are not enabled**. The synthetic lifecycle tests preserve this established behavior rather than incorrectly demanding a 503 from the legacy route. Do not confuse a pending legacy registration with a verified and authorized new school.

## Still required before public onboarding
1. Protected Cloudflare Worker **serving-version** audit on `main` with approved real binding policy and no production flag changes.
2. Review this PR's Worker Quality Gate, then deploy via an independently approved production release only after safe synthetic staging E2E testing. Do **not** merge simply because the unit tests pass; a Worker file change could trigger production deployment.
3. Real, isolated staging tests: first email provider failure followed by successful retry, exhausted attempt window followed by successful retry after one hour, invalid/expired links, replay rejection, applicant-only login, MFA approval, tenant provisioning, billing TEST-only, and zero Nipe production mutation.
4. Independently verify sender authorization, recipient inbox delivery and correct canonical application hostname. Never log the verification token or pass it through chat.

**Release status:** Applicant onboarding NO-GO; changes here are a reliability prerequisite, not production authorization.

## Staging acceptance checkpoint (2026-12-09)

Read-only inspection of the isolated `damp-bird-25634962` QA master verified **zero** `platform.registration_applicant_accounts` rows. No actual applicant account, real verification-link delivery or credential redemption in staging has been executed. The historical single synthetic QA tenant and its unrelated billing records remain untouched.

A synthetic end-to-end request harness for the existing applicant Worker handler now covers school registration, mocked sender and canonical link, token inspection, single-use redemption and replay rejection, password creation, applicant-only login, session, logout, untrusted destination rejection and disabled verified applicant feature fallback. The **Worker Quality Gate passed** after the fixture was corrected; it does not establish a real provider delivery or actual QA Neon database transaction.

Before production approval: protected staging Resend/Turnstile bindings must be verified, an owner-controlled QA inbox must receive the actual single-use link, the link must redeem only once on the isolated QA environment, and licence + academic access must remain blocked until authorized. No live production Nipe records may be used to create the test school.

**Current release decision: NO-GO for real applicant onboarding; code coverage improved, real controlled staging E2E pending.**
