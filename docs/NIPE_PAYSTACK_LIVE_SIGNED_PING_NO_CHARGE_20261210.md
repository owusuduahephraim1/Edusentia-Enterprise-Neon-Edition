# Nipe Live Paystack: signed webhook ping-only diagnostic

**Scope:** accept a Paystack-generated, cryptographically signed no-charge ping on the existing webhook URL without enabling checkout, initializing a transaction, reading payment data or altering school licences.

Webhook: https://api.edusentia.com/api/billing/paystack/webhook

## Verified integration context
The protected GitHub Live Paystack GET preflight succeeded on 10 December 2026, attempt 2: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48625093730 . It verified Live merchant API authentication, but NOT webhook delivery. The optional modern Paystack endpoint inventory was *not_registered*, while the legacy Dashboard URL was configured separately. Per Paystack, a legacy Dashboard URL can receive the newer signature header when a Live signing secret is active: https://paystack.com/docs/v2/developer-tools/integration/webhooks . A dedicated Paystack ping API only works with a real registered modern endpoint code: https://paystack.com/docs/api/webhook-endpoints/ . Never invent an endpoint ID or claim a provider ping occurred.

## Default-OFF diagnostic mode in Worker
The source code and Worker variables stay disabled by default. A future protected, reviewed diagnostic-only Worker version may temporarily set the following without authorizing checkout:

- PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED=true, with PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT a UTC timestamp less than six hours ahead.
- PAYSTACK_WEBHOOK_SIGNING_MODE=modern with the actual protected Live PAYSTACK_WEBHOOK_SECRET using the whsec_ format.
- PAYSTACK_MODE=disabled, PAYSTACK_LIVE_APPROVED=false, BILLING_CHECKOUT_ENABLED=false, unchanged from the payment-disabled baseline.

The route accepts HTTP 200 **only** for POST application/json, small body, valid fresh modern Paystack-Signature HMAC-SHA512 over timestamp plus raw bytes, and JSON event exactly ping. It rejects legacy-only signatures, invalid timestamps, malformed/oversized requests and other events. Signed charge.success returns 503 without database access. No customer details, body or secrets enter logs. A verified no-charge ping emits only a safe paystack_signed_ping_verified event and correlation ID.

## Actual provider-to-serving-Worker acceptance, NOT YET EXECUTED
1. Record the original production Worker version, routes, 100% traffic, exact rollback and correct protected Live signing-secret identity. Use only official Wrangler and GitHub approval, not direct unreviewed production edits. No alternative Worker code or student-alias features may ride on this release.
2. Stage a separate diagnostic-only version at zero traffic, with checkout and provider payment modes disabled. Zero-traffic previews do not establish acceptance by the public serving URL. Any temporary production-serving activation requires separately reviewed bounded release, automatic expiry and rollback.
3. From the genuine Paystack Live Dashboard or a real registered endpoint, request one **provider-generated**, no-charge signed ping to the exact serving webhook URL if that mechanism exists. Current legacy-only setup does not itself demonstrate that API ping is available.
4. Correlate the Paystack delivery record and HTTP 2xx with the exact serving Worker version and the paystack_signed_ping_verified log marker. No synthetic request or locally generated HMAC counts as provider delivery. Do not expose raw payloads or secret values.
5. Immediately restore the disabled mode, clear diagnostic flag/expiry, preserve checkout OFF, and verify school billing records/licence remain unchanged. If provider has no available no-charge signed event mechanism, the Live signed delivery gate remains unproven without an independently authorized real provider event.

## Synthetic acceptance delivered by this PR
The new integrated tests run the real Worker webhook verifier with simulated secrets and raw-body HMAC, covering valid ping, body tampering, wrong key, expired/replayed timestamps, legacy downgrade, non-ping rejection, disabled checkout, expiry, JSON/size limits, no database calls, and exact URL/method behavior. Dedicated GitHub Actions uses no production secrets, sends no HTTP requests to Paystack and cannot promote the Worker.

No actual signed provider ping, payment, checkout activation or production Worker deployment is claimed by this PR.
