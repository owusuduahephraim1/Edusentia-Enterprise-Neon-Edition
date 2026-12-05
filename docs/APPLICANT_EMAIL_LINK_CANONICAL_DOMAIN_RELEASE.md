# Applicant verification link: canonical school application domain

**Prepared:** 2026-12-05. **Production status:** Link configuration is ready, but **applicant onboarding remains disabled**. This is not a production email, Paystack or school activation authorization.

## Problem and correction

The production Worker supports GitHub Pages for legacy app/CORS origin (`APP_ORIGIN=https://owusuduahephraim1.github.io`, `APP_BASE_PATH=/Edusentia-Enterprise-Neon-Edition`) while Edusentia's main school application is `https://app.edusentia.com`. Prior applicant email code used those legacy variables to build verification links. A future activation would therefore have emailed the GitHub Pages URL instead of the intended custom-domain school portal.

The Worker now uses **`APPLICANT_SETUP_URL`**, separate from CORS and legacy application settings:
- Production: `https://app.edusentia.com/applicant-setup.html`.
- Synthetic staging: `https://edusentia-library-staging.pages.dev/applicant-setup.html`.

The generated link is HTTPS only, must have exactly the path `/applicant-setup.html`, must have no preconfigured query or fragment, must have no URL username/password and must match `APP_ORIGIN` or one of the separately configured `ADDITIONAL_APP_ORIGINS`. Only the server-generated single-use `token` query parameter is added. Missing, inconsistent, untrusted or non-HTTPS destination configuration returns an `applicant_configuration_error` (HTTP 503), rather than emailing a bad link.

No change is made to `APP_ORIGIN`, the legacy application link, CORS, session cookies, login, database schema, tenant access, payments or production activation flags. This behavior is a Neon-only applicant feature that supplements, but does not silently replace, the preserved Supabase reference workflow.

## Evidence

- Both `https://app.edusentia.com/applicant-setup.html` and `https://edusentia-library-staging.pages.dev/applicant-setup.html` respond with the Edusentia email-verification page; Pages may rewrite `.html` to an extensionless URL.
- `tests/applicant-setup-link-policy.test.mjs` verifies both destinations and rejects unsupported schemes, malicious domains, user credentials, query/fragment injection and setup links outside the configured allowed-origin list.
- Existing single-use token, 30-minute expiration, 12-character password, Turnstile and access-gate assertions are retained.
- Production `SCHOOL_APPLICANT_LOGIN_ENABLED` remains unset/disabled, `SCHOOL_ACCESS_GATE_ENABLED=false`, `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled` and `PAYSTACK_LIVE_APPROVED=false`.
- Staging uses its dedicated nonproduction Pages host, Neon's synthetic QA environment, dedicated staging R2 and disabled billing.

## Real end-to-end acceptance remains blocked until provider setup

The owner must verify the sender domain and configure a real transactional email provider (`RESEND_API_KEY`, `EMAIL_FROM`), a protected test inbox, valid Turnstile, and a protected school-access gate before testing applicant registration. External company mail (for example Zoho info@ and support@) is separate from transactional sending. Do not place API keys, verification tokens, account passwords, MFA codes, personal school data or student records in repository files or GitHub logs.

Staging must then prove registration, receipt of a single-use link at the correct host, token redemption, replay rejection, password setup, login, school review, approval, provisioning, unpaid blocking, MFA and cancellation. Test using only synthetic school data and a controlled inbox. Verify the first real school separately under the signed SaaS, DPA, Paystack and recovery gates in `docs/MULTISCHOOL_LAUNCH_RELEASE_EVIDENCE_2026-12-05.md`.

**Go/no-go:** This release corrects a future broken email link. It does **not** authorize a live verification email, automatic new tenant provisioning, Paystack Live, or public sign-up.
