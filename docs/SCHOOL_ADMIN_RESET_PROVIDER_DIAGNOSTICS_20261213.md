# 2026-12-13: School admin password-reset email delivery, incident diagnostics

## Verified production evidence (read-only)
- Protected release #5 succeeded; the 100% serving Worker version was
  `910ca254-254c-4728-bef4-b5930b58f451`.
- Two browser `POST /api/public/access-recovery` calls returned HTTP 202 at
  approximately 00:22:40 and 00:33:17 UTC. Those are intentionally generic
  acceptance replies and **do not attest Resend delivery**.
- The master database recorded two matched `password_recovery` handoffs for
  FEC, each invalidated in less than one second. Their recipient match checks
  passed, so the problem is after identity matching and token creation.
- Source inspection: `requestSchoolPasswordReset` invalidates the handoff
  for non-2xx Resend responses **and** transport failures without recording
  which failure happened. The uploaded Cloudflare export contains no
  school-reset-specific provider event, so the actual Resend status remains
  unknown. Do not infer that it is 401, 403, 429 or a network timeout.
- The user-provided UI screenshot shows the old `Registered primary contact
  email` label, whereas the current version-controlled HTML uses `Registered
  school administrator email`. Check browser refresh and actual published
  asset provenance before opening a UI patch. Do not change the identity
  matching model back to the historical registration contact.

## Corrective code (this PR)
- Emit **only** fixed redacted service fields and status codes after each
  provider acceptance or failure:
  `{level,service:"school-admin-password-reset-email",outcome,code}`.
- Allowed codes: `provider_http_NNN`, `provider_invalid_http_status`,
  `provider_transport_uncertain`. No exception text, API response bodies,
  account existence, usernames, emails, school identifiers, token hashes,
  reset URLs, or idempotency keys in logs.
- Continue generic HTTP 202 to prevent account enumeration.
- Preserve single-use 30-minute expiry, tenant isolation, verified
  administrator recipient, rate limits, and fail-closed token invalidation.
- No proactive retries or additional outgoing emails in this PR. Synthetic
  acceptance tests cover provider 401, 403, 422, 429, 503, success and
  transport failures, with explicit absence of identifiable information.

## Production release and decisive follow-up
- Keep prior Paystack Live checkout, Resend, Neon and R2 bindings unchanged.
- Do not directly deploy the checked-in Worker. After PR merge, use the
  existing owner-protected password-reset release workflow, verified serving
  version and 100% rollback. The new code remains nonproduction until that
  workflow succeeds.
- Next **user-initiated** real password reset: find the same Cloudflare
  request trace and redacted `school-admin-password-reset-email` record.
  Interpret `provider_http_2xx` as Resend accepted, not inbox delivered.
  Interpret `provider_http_4xx/5xx` as provider rejection; diagnose sender,
  API permission, rate limit or validation using **the exact returned HTTP
  status**, not guesses. `provider_transport_uncertain` requires egress
  investigation.
- Do not expose, resend or retrieve any raw reset link through operational
  logs. Do not change the existing password during debugging.
- Current two real reset links are invalidated; do not suggest opening them.

## Separate, unrelated notification dispatcher defect
- Scheduled Cloudflare logs show two tenant notification failures with
  `Access denied`. Database inspection confirms in Nipe/FEC that
  `public.claim_notification_jobs` is SECURITY DEFINER owned by
  `edusentia_runtime`, but its internal allowlist excludes that role.
- Handle this separately with strict function EXECUTE grants and protected
  tenant migrations. It does not explain the direct password-reset Resend
  failures; do not combine these two production changes under one
  unreviewed rollout.
