# Protected real applicant verification email, isolated staging only

**Date:** 11 December 2026. **Status:** QA implementation awaiting controlled owner dispatch. This is not a production applicant or commercial release.

## Verified starting point

- [Applicant Self-Service Owner Staging Read-only Readiness #5](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48882280725) passed against main `a74b89a`.
- QA project `damp-bird-25634962`, branch `br-cool-sun-be6i7z3v`, master `edusentia` has applicant migrations installed, zero registrations and zero applicant accounts. The isolated QA auditor is read-only. The restricted QA Worker role has applicant/registration DML permissions.
- Existing dedicated staging Worker and Pages have verified metadata. The staging Worker currently has applicant login disabled, a protected Resend sender, staging Turnstile and no enabled commercial collection.
- Production Nipe stays active with one separate pending Frihands application, which must not be touched.

## One controlled real-email gate

Workflow: `.github/workflows/applicant-staging-real-email.yml`

The owner alone may choose `SEND_ONE_QA_VERIFICATION` from `main` in GitHub Actions and approve access to the protected **teacher-library-staging** environment.

Its protected job performs, in order:

1. Validate main/owner/explicit intent, Worker compilation, staging dry-run, exact synthetic QA Neon host/branch and roles, zero applicant baseline and absence of inherited production school data.
2. Verify the existing Cloudflare staging R2 bucket and Pages project. No new paid resources.
3. Generate a fresh 256-bit private QA authorization key in the ephemeral GitHub runner, without echoing it; bind a *temporary staging-only* config with `SCHOOL_APPLICANT_LOGIN_ENABLED=true`, `SCHOOL_ACCESS_GATE_ENABLED=true`, `TURNSTILE_TEST_MODE=true`, and all billing/Paystack modes disabled. Production Wrangler config is unchanged.
4. Deploy only `edusentia-enterprise-neon-api-staging` from the independently attested synthetic QA worker connection. Wrangler preserves the existing protected Resend binding. Verify the actually serving version's configuration and sender secret without revealing values.
5. Publish **only** the pre-existing `edusentia-library-staging` Pages branch. Hash-verify the actual applicant setup, status, JavaScript and config assets against the code.
6. Confirm an unauthenticated registration request without the private QA key is denied, despite test Turnstile accepting dummy tokens.
7. Submit **one** real staging Worker registration for synthetic `QA Applicant Verified Email Pilot` using only `info@edusentia.com` as the real recipient and Cloudflare's test-only Turnstile token. Require HTTP 201, verification-required response, one matching pending QA registration and one hashed 30-minute verification token in the synthetic QA master.
8. Confirm anonymous applicant session access is denied. Erase the runner's temporary secrets and config.

The staging Worker requires a private ephemeral header for registration and resend when test Turnstile is active, and **only** the fixed owner inbox is eligible. Outsiders cannot make unlimited public QA registrations using Cloudflare's test keys. The private key remains bound to staging for this QA run and never appears in repository files or runner output.

## What this proves and does not prove

HTTP 201 from the serving Worker plus the matching QA database state proves that the application accepted the registration and initiated its verified-email flow. The Worker implementation treats a successful Resend API response as provider acceptance only.

**Actual recipient inbox receipt, canonical link redemption, 12+ character password creation, token replay rejection and applicant-only login must be completed and verified separately.** Do not label a provider response as confirmed inbox delivery, successful login or school onboarding.

On a successful one-send run, open the exact verification email in the existing Zoho `info@edusentia.com` mailbox. The email should contain a single-use link to `https://edusentia-library-staging.pages.dev/applicant-setup.html`. Open the link within 30 minutes, create a unique **QA-only** password, and sign in to `https://edusentia-library-staging.pages.dev/applicant-status.html`. **Do not send the email link, token, password, inbox screenshot with token or any sensitive credentials into GitHub or chat.** The restricted school application must remain pending, with no tenant, billing, academic or privileged module access.

If the provider times out or returns an ambiguous response, **do not rerun the whole workflow**. Inspect the staging QA database state and provider deliveries first, then implement a separate controlled resend if necessary. A second workflow run creates a fresh authorization and could cause a second message. No production school registration, real payment or licence activation is permitted.

## Production release is separate

The generic Worker deployment gate blocking unrelated student public aliases must never be bypassed by staging QA. Any future applicant production rollout requires a separate owner-protected exact-commit release with paid-access parity, Nipe SBA and licence verification, issuer-only production email recipient restrictions removed, rollback readiness, and live tenant identity attestation. Public checkout remains blocked until commercial finance/security acceptance; the owner-deferred enhanced recovery project stays outside this task and existing backup safeguards remain unchanged.

## Owner-only verification after completing the email link

After receiving the QA email, completing the one-use staging link and successfully signing into the staging applicant status page, select **Applicant Self-Service QA Redemption Read-only Confirmation** in GitHub Actions. On `main`, use the explicit `CHECK_QA_REDEMPTION_READ_ONLY` action and approve `teacher-library-staging` if prompted.

That workflow reads only the existing QA master through the restricted `edusentia_qa_auditor` and reports one of three safe states: `EMAIL_VERIFICATION_PENDING`, `PASSWORD_CREATED_LOGIN_PENDING` or `VERIFIED_SIGNED_IN`. It confirms hashed password presence and consumed verification token, an actual unexpired applicant login session, and no provisioned school tenant. No token, password, personal information, secret connection or school records are returned. Failure is deliberate if the actual user journey is incomplete or the QA source identity has changed.

The 30-minute one-time verification link may expire before the user completes it. In that situation the QA test is incomplete; do **not** rerun the entire one-email workflow or create another school registration automatically. First reconcile the existing QA registration and provider delivery, then use a separately authorized controlled resend.

## Permanent correction after staging acceptance run #13

[Failed run #13](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48889737250) passed the synthetic QA Neon audit and uploaded the staging Worker, then failed before Pages or email. Its Wrangler output listed only `DATABASE_URL`, `SESSION_PEPPER`, and `APPLICANT_QA_REGISTRATION_SECRET`; the required Resend and Turnstile secret bindings were not enumerated. Separately, the application-specific verifier was incorrectly calling a generic binding normalizer that intentionally discarded R2 `bucket_name`, which would reject even a correctly scoped QA bucket.

The repair preserves the R2 bucket identity in the QA-only binding normalizer and reattests the actual serving Worker version. Each protected QA deployment now includes all protected credentials explicitly, including the public **test-only** Turnstile secret and a **separate staging Resend API key** held as the GitHub environment secret `TEACHER_STAGING_RESEND_API_KEY`.

**One-time account setup:** In GitHub, go to **Settings > Environments > teacher-library-staging > Environment secrets** and add `TEACHER_STAGING_RESEND_API_KEY`, using a dedicated Resend API key authorized for Edusentia's existing verified sender. This is a secret value; do not paste it into chat, commit it to Git, or include it in an Actions input. Do not copy Paystack secrets or an unrelated production tenant/database credential. After that setup, invoke the same owner-only `SEND_ONE_QA_VERIFICATION` action on the current `main` branch.

The workflow automatically locates the latest historical **certified staging-only** version (correct staging origin, locked applicant registration, protected Resend and Turnstile secret descriptors, separate staging R2 and disabled commercial features). If the previous failure left staging on an incomplete QA version, it restores that verified staging baseline first, using Cloudflare Worker version history. No secret is read or printed. No other Worker and no production version may be selected. The baseline version ID is retained only in the temporary protected Actions runner for this one run.

Before ANY new staging deployment, the workflow refuses missing or malformed staging Resend credentials. On upload, it verifies the serving version's full protected secret inventory, fixed recipient, exact staging R2 bucket, test-only human verification, licence gate and disabled Paystack. If a deployment or binding validation fails, it automatically restores the last certified staging version **before** any real provider email is sent.

This eliminates both the erroneous R2 metadata comparison and implicit reliance on missing old secrets. A failure of the provider itself or later user verification is a separate issue and is never reported as a successful real inbox receipt.

**Important:** Rerunning failed jobs on #13 reuses the old commit and must not be used. Start a new owner-dispatched run on the new reviewed `main` commit after the protected staging Resend secret is configured. A successful synthetic QA registration does not constitute production school approval, school provisioning or live checkout.
