# Paystack Live webhook delivery evidence, read-only API

Scope: Nipe Enterprise signed webhook verification only. No school database recovery work, transaction, resends, Worker deployment, payment enablement, or Live key disclosure.

Paystack introduced the [Webhook Events API](https://paystack.com/docs/api/webhook-events/) in 2026. Its documented read endpoints are `GET /integration/webhooks/events` (paginated history), `GET /integration/webhooks/events/lookup` and `GET /integration/webhooks/events/{id}` (per-event evidence including URL, provider status and response code). **The resend POST endpoints are explicitly outside this scope**, because resends are not idempotent. Their documentation is not a safe substitute for a no-charge Ping API.

The script `scripts/nipe-paystack-live-webhook-events-readonly.mjs` authorizes only:
- `GET https://api.paystack.co/integration/webhooks/events?limit=20`
- `GET https://api.paystack.co/integration/webhooks/events/{24-hex-event-id}` for up to five events explicitly marked `domain:live`, `event_name:ping`, `status:Delivered`.

It refuses `sk_test` keys, malformed provider data, non-200 results (with a distinct 403/unavailable indication), wrong merchant event identity, and wrong or ambiguous target URLs. It reports only aggregate candidate counts and whether pagination remains. The response may include payment payloads and customer PII; **none is printed or persisted**. A delivered 2xx `ping` to the exact webhook URL is only **provider-side delivery evidence**, not cryptographic evidence that the serving Worker used the matching active signing secret. Correlate with a real `paystack_signed_ping_verified` Worker log marker for the same time/window and exact version before certifying a signed delivery.

**Actual source baseline:** Existing Live webhook URL `https://api.edusentia.com/api/billing/paystack/webhook` is a legacy all-events entry. The Paystack Endpoints API is still pilot-gated and has no verified modern endpoint ID. Provider support request sent 10 December 2026, thread id `1a261ea88851fae2`, no reply as checked 11 December. Production Worker original version `429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8` remains the last verified 100%-traffic version; diagnostic-only version `0f852a18-08da-4e16-9be2-29a47b513c55` is uploaded only at 0%, with diagnostic OFF. No charge or Live payment is authorized.

The GitHub Actions workflow runs no-secret tests on PR/main. The **actual Live GET** only runs on owner-initiated `workflow_dispatch` from main, after the existing `paystack-live-verification` reviewer approval; it cannot activate on a push or pull request. Keep self-review prevention, required reviewers, admin bypass restrictions, branch restrictions and no payment unchanged. If permission is denied, report `unavailable` instead of falsely declaring a missing event.

For a genuine provider-generated no-charge ping, wait for Paystack to confirm access or a supported test mechanism. A locally signed event or test payment does **not** establish live-origin signed delivery to the serving Worker.