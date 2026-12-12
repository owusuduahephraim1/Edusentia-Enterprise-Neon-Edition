# Owner-protected release: school administrator password email reset

## Existing behavior and new feature
This is for the isolated school System Administrator, not the Platform Super
Administrator or MFA recovery. The existing public access-recovery path
creates a protected manual request. The new feature changes password-only
requests to a 30-minute, single-use email link when the deployed capability
flag is active. MFA and combined password/MFA recovery remain manual.

The sign-in UI checks GET /api/public/password-reset-capability. If the live
Worker lacks the endpoint or returns disabled, the screen retains the
manual recovery message. It must not claim an email will be sent prematurely.

## Security and user-journey acceptance
1. POST /api/public/access-recovery requires action-bound Turnstile and the
   correct school identity plus registered primary contact email.
2. The lookup requires an active isolated tenant and current System
   Administrator login-directory record. The link is always sent to the
   administrator email stored in tenant control, even if primary contact differs.
3. HTTP 202 generic responses for unknown identity, quotas or Resend failure
   prevent account enumeration. One active request per ten minutes and at most
   five issuances per day per tenant. Owner-issued initial handoff unaffected.
4. Token uses 256-bit randomness, a peppered SHA-256 database hash, a 30-minute
   expiry and a canonical HTTPS app URL. No token, password, or recipient is
   logged. Sender and reply-to use the existing approved system email setup.
5. Token is consumed before credential mutation, cannot be replayed, and
   tenant sessions and pending MFA challenges are revoked. MFA factors remain.
   A lost consumed token must be replaced by a fresh request; never replay it.
6. No payment, licence, student data, Paystack callback or other tenant change.

## Required production gates
- Green Worker Quality Gate and synthetic PostgreSQL 17/provider acceptance.
- Read back the actual serving 100% Cloudflare Worker version and confirm it
  is the email-enabled commercial release, not the older billing-only version.
- Use an owner-protected release with the existing protected GitHub environment.
- Install additive master-only migration
  0025r_self_service_school_password_reset.sql; verify registration, payment
  and tenant-control data digests unchanged before and after.
- Build a zero-traffic candidate from exact approved commerce with only the
  reviewed school-reset/email overlay. The checked-in Wrangler source remains
  checkout-disabled and must never be deployed wholesale to production.
- Set SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED=true on the candidate only,
  preserving PLATFORM_EMAIL_NOTIFICATIONS_ENABLED=true and all existing
  Paystack Live, Neon, R2, session pepper and Resend bindings.
- Attest all Live/candidate metadata except the explicit new feature flag,
  verify canonical origin, then owner-protected promote to 100% traffic.
  Reject split traffic, unexpected serving changes or merchant drift.
- Post-release health, anonymous auth restriction, existing webhook
  protection and capability probes must pass; roll back to the immediately
  previous verified email-enabled Worker on failure.
- Perform one separately approved real recipient acceptance in a controlled
  administrator account, validating inbox delivery, link expiry/replay,
  session revocation and preserved MFA.

## Current state
The pull request adds code, UI compatibility, synthetic SQL/provider tests and
this runbook. It does NOT perform any production migration, account reset,
real email delivery, payment, or Cloudflare Worker promotion.
