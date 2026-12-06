# Applicant verification delivery outbox: inactive design foundation

**Date:** 2026-12-06. **Status:** PROPOSAL ONLY. Not deployed, not installed, not wired to registration, not approved for production or live staging registration.

## Problem and invariants

As confirmed in issue #130, the active `worker/src/applicant-onboarding.ts` creates a pending registration before obtaining verified acceptance from Resend. The separate resend route rotates the token and consumes attempts before provider acknowledgement. Dropped responses, 429s, 5xx errors and timeouts may leave accounts stuck without a working email, and repeated attempts can invalidate already-delivered links.

Preserve: disabled public signup by default; registration-scoped cookie only; captcha and anti-enumeration; original 90-second human resend throttle; max five human requests with a reviewed next-day recovery policy; 30-minute single-use tokens; 12+ character password; verified account gating; strict tenant/licence separation; no live Paystack. Production Nipe database and credentials are out of scope.

## Phase 1 contained in this PR

- `worker/src/applicant-delivery-policy.ts`: pure deterministic verification-token derivation from two UUIDs and existing `SESSION_PEPPER`, stable Resend idempotency key per delivery, provider disposition and capped retry schedule. **No export is invoked by a live route.**
- `tests/applicant-delivery-policy-foundation.test.mjs`: offline tests for stable replay, independent delivery IDs, retry statuses, ambiguous timeout, terminal 4xx/suppression, five-attempt ceiling and token lifetime.
- `database/proposed/0025n_applicant_verification_outbox.sql`: master-only schema candidate with unique active-row constraint, due index, optional provider ID, lease, and current-delivery pointer. It is intentionally outside `database/migrations`, so the standard master installer will not apply it.

## Phase 2 needed before any integration or activation

1. Review schema ownership, compatibility and least-privilege SQL on a disposable QA master; add an explicit authenticated Worker role grant for the **actual** staging database login, as appropriate. Never copy the live school's data or use its provisioning credentials. Independently prove initial registration and outbox row are written atomically, not one without the other.
2. Record a single outbox row per email attempt and derive the token from the outbox ID. Store only the existing salted/hash-bound verification-token digest, never the raw URL or token; derive the same token on uncertain replay. Require a current-delivery ID comparison before sending. Do not rotate a token while a previous delivery is still in flight. On a human-requested resend, handle existing queued, retry, accepted and terminal deliveries explicitly, with concurrency-safe SQL.
3. Claim due rows using a single transaction with row locking (`FOR UPDATE SKIP LOCKED` or equivalent atomic `UPDATE ... RETURNING`). Set a bounded lease; recover abandoned leases safely; release status atomically and never mark a different delivery as accepted. Enforce a small dispatch batch and work budget. **A schema index is not a worker queue or a claim function.**
4. Call Resend with a stable `Idempotency-Key` for the same delivery, with identical recipient/from/subject/text. Resend documents 24-hour idempotency retention; the local policy stops automated retries before the 30-minute verification-link expiry. Treat a lost response as ambiguous, not as definitive rejection. A received 2xx response still requires validated provider response data before recording a provider message ID. Log opaque outbox IDs and error categories only, never tokens, links or recipient addresses.
5. Retry 408/425/429/5xx and ambiguous network failures using bounded 90s, 180s, 360s, and 480s delays, subject to link lifetime and max five actual provider attempts. Provider 400/401/403/409/422 and suppressed or hard-bounced outcomes require terminal handling or investigated remediation, not blind repeat sending. Add backpressure and transient service outage tests. Human resend caps and worker transport-attempt caps must be distinct.
6. Build authenticated and replay-protected Resend webhook intake for `email.bounced`, `email.complained` and `email.suppressed`. Do not accept unsigned provider event claims. Correlate by opaque Resend email ID and enforce recipient suppression without exposing applicant existence. Add operator-only remediation for a mis-entered or blocked address with verified ownership checks.
7. Stage synthetic end-to-end verification (single email, user-controlled test mailbox, password setup, pending status, MFA/approval and tenant provisioning), then examine duplicates, expired tokens, concurrent retry claims, failure recovery, a fake bounce, final suppression and privacy-safe logs. Never use a production school or a payment operation to test.

## Release safety

The active code remains **unfixed** until the above integration, schema installation and CI are independently certified. PR #138 is a separate critical protection against the old unverified registration fallback; it must be released under its existing guarded path before opening signup. Do not merge this outbox foundation expecting the email problem to be resolved.

Worker changes trigger protected code release: `PAYSTACK_PROD_CODE_RELEASE_APPROVED=true` only after an owner-reviewed snapshot/restore, Nipe read-only checks, and operator approval. Reset the variable after a successful approved release. No automatic activation of `SCHOOL_APPLICANT_LOGIN_ENABLED`, billing checkout or Paystack Live.

## External provider references

- Resend 24-hour send-idempotency behavior: https://resend.com/changelog/idempotency-keys
- Suppression events and visibility: https://resend.com/changelog/email-suppression-visibility
- Recipient-specific webhook event outcomes: https://resend.com/changelog/webhook-event-visibility

This proposal must not be interpreted as proof of successful Worker-originated mail, verified webhook signatures, installed QA schema or live signup readiness.
