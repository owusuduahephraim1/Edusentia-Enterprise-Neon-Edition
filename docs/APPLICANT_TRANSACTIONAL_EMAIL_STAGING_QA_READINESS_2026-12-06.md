# Edusentia | Applicant transactional email readiness and synthetic QA

**Prepared:** 2026-12-06. **Decision:** Preparation only, **NO-GO** for enabling public applicant registration or live payments.

## Existing implementation verified

- The application already implements a Resend-compatible outbound email request in `worker/src/applicant-onboarding.ts`; do not create a duplicate delivery system.
- Registration emails link to the configured `APPLICANT_SETUP_URL`, independently from the legacy application CORS origin. Production: `https://app.edusentia.com/applicant-setup.html`. Isolated staging: `https://edusentia-library-staging.pages.dev/applicant-setup.html`.
- Verification tokens are random, hashed at rest, expire after 30 minutes and are consumed by a single conditional update. Passwords require at least 12 characters with letters and digits; applicant sessions have no school permissions. Production applicant auth is disabled.
- `tests/applicant-email-provider-mock.test.mjs` tests the existing Resend request/headers, staged destination, idempotency, missing credentials, invalid destinations, provider HTTP failures, thrown network errors and production disabled flags. Its provider is **in-memory mock only**. It does **not** prove real domain verification, inbox delivery, provider account authorization, Turnstile, database acceptance, or full registration E2E.
- Preserve the independently verified canonical-link and all-role access tests. Never alter existing Nipe school records during testing.

## Owner-managed service enrollment, before isolated staging E2E

1. Choose Resend or approve a compatible reviewed transactional provider. A business mailbox or Cloudflare inbound Email Routing is not, by itself, an outbound transactional email provider.
2. Identify a sending identity controlled by Edusentia, ideally a dedicated transactional subdomain. Verify its DNS ownership in the chosen provider. Publish **only the provider-issued** SPF, DKIM and (if applicable) return-path/bounce records, and verify DMARC policy and domain alignment. Do not guess or overwrite the domain's existing MX/SPF records.
3. Have the provider dashboard report the domain as verified. Test permitted sending, suppression/bounce behavior and delivery to a dedicated owner-controlled QA inbox. Do not use `@example.test` addresses for actual delivery.
4. Put the API credential only into the **protected staging Worker secret** `RESEND_API_KEY`, and set `EMAIL_FROM` to the verified approved sender. Keep both out of GitHub source, PR comments, CI output and chat. Avoid sharing secrets with production until separately approved.
5. Verify Turnstile and its isolated synthetic QA test configuration; do not weaken the production CAPTCHA. Validate that the QA Worker is connected only to `damp-bird-25634962` (synthetic Neon QA), never `calm-grass-25059501` (live Nipe production). The isolated staging R2 and QA Worker may be used only with explicit deployment approval and clean synthetic data.
6. Document test sender, DNS verification timestamp, provider account owner, evidence of inbox receipt (excluding the token), bounced/failed delivery behavior, sender restrictions and incident contact. Never put a token or password in audit artifacts.

## Staging acceptance cases (not yet executed)

| Case | Expected proof |
|---|---|
| Synthetic Basic/JHS and SHS application | Authorized CAPTCHA, unique registration, no school workspace before approval |
| Email send | Real provider accepts a message, expected canonical staging host, permitted QA recipient receives link |
| Token and password | 30-minute expiry, one-time use, 12+ character password, replay/invalid token rejected |
| Applicant login and review | Applicant-only cookie/session, pending screen, no school tenant/data APIs |
| Resend and rate limits | Generic responses, 90-second resend interval, capped resends and lockouts |
| Failure and recovery | Provider outage, retry policy, bounce/suppression, no impossible-to-recover pending applicant |
| Super Admin review | Protected MFA approval/denial, one-time credential transfer, separate isolated tenant |
| Unpaid and expired tenant | Server-side business/R2/backup restrictions for all school roles, administrator-only renewal |
| Billing | TEST-only provider verification and signed callback under separate controlled QA; no live collections |
| Regression | Production Nipe untouched; no public applicant login, payments, enabled prices or new production school |

### Important known integration risk to verify

During initial school registration, the current implementation inserts the pending registration and token hash **before** asking Resend to accept the email. A provider failure returns `503` after the insert. Confirm the applicant can recover through the existing generic verification-resend flow, including captcha and cooldown, without creating a duplicate account. If that recovery is not reliable, implement and test a server-side recoverable state or a durable dispatch queue before any staging activation. A mocked send-only unit test does not settle this.

## Production settings that must remain unchanged

`SCHOOL_APPLICANT_LOGIN_ENABLED` unset/disabled; `SCHOOL_ACCESS_GATE_ENABLED=false`; `BILLING_CHECKOUT_ENABLED=false`; `PAYSTACK_MODE=disabled`; `PAYSTACK_LIVE_APPROVED=false`; `PAYSTACK_WEBHOOK_SIGNING_MODE=disabled`. The one-time `PAYSTACK_PROD_CODE_RELEASE_APPROVED` must remain `false`. **Do not merge a Worker/config change that triggers protected production publication without the separately approved release gate.**

## Launch evidence / ownership

MAIL-02 (transactional sender), AUTH-01 (applicant authentication) and SEC-01 (paid access) remain **BLOCK** until actual controlled end-to-end proofs are recorded. MAIL-01 (Zoho/business mailbox), PAY-01, FIN-01, BKP-02 and legal/privacy gates remain separate. Record evidence in `docs/MULTISCHOOL_LAUNCH_RELEASE_EVIDENCE_2026-12-05.md` only after independently verifying each gate; do not claim mock tests complete provider enrollment or authorize commercial onboarding.

**Next approved activity:** run the mock tests as part of the repository quality gate. Once the sender-domain ownership and protected QA inbox are established, run the strictly isolated staging E2E with an explicit owner-controlled staging opt-in.
