# Edusentia platform transactional email notifications

**Project:** Edusentia Enterprise Neon Edition. **Developer:** Nana K IT Solutions Consult.
**Scope:** Reusable system-wide school registration, billing and licence email service.
**Release:** Protected code + additive master migration + zero-traffic Cloudflare version + approved 100% promotion. A merged PR is NOT proof of production enablement.

## Email event matrix

| Committed source event | Owner, info@edusentia.com | Verified school contact |
|---|---|---|
| Applicant verifies email and establishes password | New verified registration awaiting review | Verification completed, pending review |
| Platform Super Admin approves registration | Already aware of application in workspace | Approved, provisioning and access may still be pending |
| Platform Super Admin denies/rejects registration | Existing admin review record | Neutral decision, support reply-to |
| Server confirms Paystack Live payment (matching order, amount and provider) | Payment awaiting protected authorization | Payment verified, awaiting licence code |
| Server completes paid licence redemption and billing order becomes active | Existing finance/paid order record | Subscription activation and expiry |

**No email is generated when an application is merely submitted and unverified.** This prevents public registration spam and prevents sending application status to an address whose owner has not been verified. All email recipients are selected from stored production records, never from payment callback parameters or arbitrary user-provided webhook destinations.

- Outbound provider: the existing **Resend** protected Worker binding and sender on the Edusentia transactional mail domain. **Reply-To:** info@edusentia.com, the existing Zoho business mailbox. Do not purchase or configure another mailbox.
- Owner notification destination is hard-coded on the server as **info@edusentia.com**. School recipients come from verified registration contact or the authorized tenant system-admin email. No student data is sent.
- Templates deliberately exclude passwords, verification URLs, authorization codes, card information, provider transaction IDs, secrets and unverified denial reasons.
- Payment and licensing notifications are **not authorizations**; the existing Paystack verification, Platform Super Admin MFA approval, protected activation code and school redemption remain authoritative.

## Reliability and administrator audit

The PostgreSQL master table `platform.system_email_outbox` is populated by database triggers **inside the same transaction** that changes the authoritative registration/billing/licence state. Sending never occurs in an API mutation handler and cannot turn a successful payment into a failed checkout.

A scheduled Cloudflare Worker claims up to 20 due jobs, protects against concurrent claims with `FOR UPDATE SKIP LOCKED`, and uses a stable `idempotency-key` for each Resend message. A failed or ambiguous send retries with bounded backoff. After eight automated attempts the event is dead-lettered; at most three separately audited, MFA-protected manual retries are allowed. Provider HTTP acceptance is marked `accepted` but is **not** misrepresented as proof that a message reached the recipient inbox.

Protected AAL2 Platform Super Administrator endpoints:
- `GET /api/platform/notifications/email`: last 100 outbox events and delivery states (never a public endpoint).
- `POST /api/platform/notifications/email/{job-uuid}/retry`: audited retry **only** for dead-letter events. Never repeats a purchase, tenant registration, approval or licence code issuance.

The existing tenant-level teacher notification dispatcher is unchanged. Outbound master events are **not** subject to a school's optional teacher-library notification licence.

## Deployment guards

1. Complete `Platform Transactional Email QA (NO LIVE SEND)` and `Platform Email Production Release (OWNER-PROTECTED)` pull-request contracts, Worker Quality Gate and relevant tenant/access tests. PostgreSQL 17 fixtures are completely disposable.
2. Merge reviewed PR into `main`. This merges code only, **not** Cloudflare deployment or production Neon DDL. The generic `Deploy Cloudflare Worker` run intentionally **fails closed** after this feature merges because its checked-in Wrangler settings are payment-disabled. This is a deliberate safety result, not a reason to turn on its generic deployment approvals. Both GitHub Pages and Cloudflare App Pages defer backend-dependent frontend publication until the separately protected **Platform Email Production Release (OWNER-PROTECTED)** workflow succeeds. No unreviewed main Worker deployment may replace Live Paystack.
3. Go to GitHub Actions **Platform Email Production Release (OWNER-PROTECTED)**, select `main`, and enter exactly `AUTHORIZE_PLATFORM_EMAIL_PRODUCTION_RELEASE`. Approve existing protected environment `paystack-live-verification` when GitHub requests it.
4. Owner-protected workflow rechecks currently serving **permanent Paystack Live** Worker `b0182f8a-991f-440c-951c-79b1811ab51d` at exactly 100%, all six approved GHS tariffs, genuine Paystack provider-origin webhook, production Neon identity and paid licence invariants.
5. Apply **only** `database/migrations/0025q_platform_system_email_outbox.sql` to master `edusentia` if not previously installed. Before/after digests must show **no changes** to prior school, registration or billing records. No user data is reinserted; migration never sends email.
6. Reconstruct the approved commerce Worker from frozen source `a99447274d9ddabd3a925049c6926878c095fe02`, overlay exact previously published commercial billing source plus only reviewed notification Worker files, compile and Wrangler dry-run. Never use an unguarded `wrangler deploy` of all current `main`.
7. Upload an **inactive** candidate with the existing Live billing and webhook settings unchanged; `PLATFORM_EMAIL_NOTIFICATIONS_ENABLED=true` is the *only* new production binding. Its secret inventory, R2, origin, tariff hash, callback policy and routes must exactly match the currently serving commercial version.
8. After protected metadata attestation, promote the new candidate to **100%** and verify health, anonymous session denial and authenticated notification history enforcement. On any failure, automatically restore the **existing payment-enabled** version `b0182f8a-991f-440c-951c-79b1811ab51d`, **not** the older checkout-disabled FEC pilot baseline.

The master email outbox schema is additive and may remain after a Worker rollback. Unsent jobs remain queued until an accepted notification-enabled version is deployed. No payments or licences are altered by email retry/rollback.

## Production acceptance

- One owner-controlled approved registration/verification path must show owner + school mail as intended.
- One controlled approved decision, verified payment and actual code redemption must show correct event types without duplicate notifications. Do **not** charge a school again solely to test email.
- Verify each Resend provider message and actual recipient inbox. Handle bounce, spam filtering and delayed delivery independently; app log `accepted` alone is not inbox acceptance.
- Verify no unrestricted notifications API access, no cross-tenant email recipient substitution and no exposure of secret values in console logs.
- Existing Frihands and Nipe historical events are **not replayed** by the migration. Only future actual committed transitions create messages.

Attribution: **Developed by Nana K IT Solutions Consult.**
