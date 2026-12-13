# Resend email sending: Cloudflare Worker redirect compatibility incident (2026-12-13)

## Evidence and root cause

The latest Frihands password reset at 00:49:57 UTC matched the registered school administrator but invalidated its recovery token after approximately 0.2 seconds. Its Cloudflare runtime diagnostic identified "provider_transport_uncertain", and the connected Resend dashboard showed no corresponding email request.

The frozen Edusentia production Worker uses compatibility_date 2026-09-20. Both the school password reset and platform notification senders used fetch() with redirect set to "error". Cloudflare explicitly documents that this redirect mode throws/rejects before network activity without the fetch_redirect_error compatibility flag or a compatibility date of 2026-12-22 or later:

https://developers.cloudflare.com/workers/runtime-apis/request/
https://developers.cloudflare.com/changelog/post/2026-11-28-fetch-redirect-error/

This is a deterministic Worker runtime compatibility issue. It does not establish a defective Resend key, rejected sender, or mailbox problem. Do not rotate production keys or change domains without new evidence.

## Minimal correction

Change both Resend request calls to redirect: "manual", which is supported by the current Worker date. Preserve the existing 200–299 response-only acceptance check. Any 3xx redirect must be rejected without following to another destination, ensuring the Bearer API key is never forwarded by a redirect. Preserve the Resend endpoint, credentials, stable idempotency keys, registered recipients, security and database logic.

Keep the frozen commercial Worker source and the existing owner-protected zero-traffic candidate, binding parity, 100%-promotion and rollback safeguards. Do not alter the global compatibility date or enable new flags across the whole Worker.

## Release and acceptance

1. Run all synthetic school reset tests, platform email tests and the new redirect compatibility guard.
2. Verify approved Paystack Live merchant and tariff bindings, Neon, R2, Resend, email notifications, and all existing tenant access restrictions remain unchanged.
3. The approved owner must dispatch School Administrator Password Reset Production on main. No real email is sent during release.
4. After successful release, one new authorized password-only recovery attempt should emit a redacted provider_http_200 (or another exact provider result). Check the recipient inbox. A successful HTTP response does not by itself prove inbox delivery.
5. Never use or disclose the previously invalidated links.
6. The separate tenant notification queue "Access denied" issue is tracked as #281 and requires its own migration and protected approval, not this Worker-only fix.

