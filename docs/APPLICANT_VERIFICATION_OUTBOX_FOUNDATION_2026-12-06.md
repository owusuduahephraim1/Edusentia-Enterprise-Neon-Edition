# Durable applicant verification delivery: gated implementation and release checklist

**Updated:** 2026-12-06. **Status:** Draft PR #139, feature OFF. Source is implemented and offline-tested; SQL remains uninstalled, staging end-to-end proof and production approval pending. This is **not** a production go-live certificate.

## Root cause and required safety

Issue #130 established that the older verified-applicant handler could create a pending school registration and consume a verification attempt before Resend confirmed email acceptance. During 429/5xx, lost responses and ambiguous timeouts, users could become stuck. Separately, PR #138 closes a legacy school-registration POST fallback that can bypass the newer login flag. Historical Supabase registration handlers are the comparison reference only, never a basis for allowing unverified Neon registration.

## Implemented in this draft PR

- `worker/src/applicant-onboarding.ts` rejects applicant endpoints unless **both** the applicant login flag and independent `APPLICANT_VERIFICATION_OUTBOX_ENABLED` flag are set, and the paid-school access gate remains enabled. For creation, it prevalidates the HTTPS link, inserts registration, pending applicant and queued email in **one Neon SQL transaction**, then attempts delivery. Provider outages cannot orphan a registration with no retryable job.
- `worker/src/applicant-outbox.ts` uses a per-delivery deterministic single-use token derived from registration UUID, delivery UUID and `SESSION_PEPPER`; only its digest is stored. The same provider idempotency key and message body are used for every retry. Atomic `UPDATE ... FROM (SELECT ... FOR UPDATE SKIP LOCKED)` claims a bounded lease with a UUID lease token. A stale worker cannot overwrite another worker's result. Automatic 429/5xx/timeout retry is bounded to five provider attempts and to the token validity window, with expired queue cleanup.
- Human-requested resend uses generic anti-enumeration responses, Turnstile, 90-second cooldown and five requests per 24-hour recovery window, without invalidating a queued/inflight delivery. Verified or email-suppressed applicants cannot obtain new verification jobs.
- `worker/src/applicant-resend-webhook.ts` verifies Resend's Svix HMAC-SHA256 over the **raw signed body**, `svix-id`, and `svix-timestamp` with a five-minute skew allowance. Provider events are indexed by unique event ID and opaque email ID; bounce, complaint and suppression updates do not store raw emails, tokens or body. Only the exact `POST /api/applicant/resend/webhook` route skips browser Origin checking, and it requires signature validation.
- `worker/src/index.ts` invokes due-job dispatch on the existing production five-minute Cron **only when the separate outbox flag is explicitly true**. Both production and staging configurations leave it unset.
- Offline tests cover stable idempotency, bounded retries, network timeouts, 403/429/5xx, no provider ID, duplicate claim refusal, schema gates, raw-body signature verification and expired/replayed/tampered webhooks.
- Owner-only candidate schema is `database/proposed/0025n_applicant_verification_outbox.sql`. It is deliberately **not** under `database/migrations`, and is not installed by the normal release workflow. It creates delivery lease and suppression metadata with least-privilege grants.

## Readiness gates not yet satisfied

1. **Merge/deploy PR #138 through protected code release first.** Until then the live legacy registration POST fallback may still accept unverified writes independently of applicant flags. Do not simulate a real registration on that endpoint.
2. **Independent synthetic QA SQL acceptance:** review the proposed schema with the correct QA database owner. Explicitly authorize any install, then prove transaction behavior, foreign keys, owner privileges, resend CTE execution and concurrent two-worker delivery locking in a disposable QA branch. Inspect that no existing QA school DB or production Nipe data is altered. Do not automatically apply it to prod.
3. **Controlled Resend integration:** configure staging-only encrypted `RESEND_WEBHOOK_SECRET` and subscribe the QA webhook to `email.bounced`, `email.complained`, `email.suppressed` and `email.failed`; verify raw HMAC and replay using live provider QA only, with an owner-controlled test mailbox. Do not upload secrets to GitHub/issues/logs.
4. **Staging retry schedule:** the staging Wrangler environment currently has no crons. Before enabling the flag, authorize and configure an isolated five-minute retry trigger or equivalent authenticated QA-only scheduler. Never assume email retries occur merely because the HTTP dispatcher exists.
5. **Close outstanding edge cases:** ensure suppression events received before the provider's success response still result in suppression once provider IDs are linked, add a privacy-safe verified-email correction flow for hard-bounced addresses, and test disconnected network/delayed webhook/drift. Verify anti-enumeration and controlled recovery without support intervention.
6. **End-to-end synthetic QA:** signed webhook, real controlled inbox, one synthetic school admission, email-verified password creation, pending approval and licence gate, and an isolated synthetic tenant provision from the certified locked template. Test denied/expired/no-plan states and protect Nipe.
7. **Production release:** evidence of qualified encrypted recent backups, restore proof, Nipe license and service check, protected `PAYSTACK_PROD_CODE_RELEASE_APPROVED` one-time owner approval, signed deployment and smoke, flag reset. Production rollout must be gradual. No automatic activation of public signup or live Paystack.

## Feature controls

- Production `SCHOOL_APPLICANT_LOGIN_ENABLED`: absent/off.
- Production `SCHOOL_ACCESS_GATE_ENABLED`: false until separately approved.
- Production `APPLICANT_VERIFICATION_OUTBOX_ENABLED`: absent/off.
- Staging `APPLICANT_VERIFICATION_OUTBOX_ENABLED`: absent/off.
- Live `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled`, and `PAYSTACK_LIVE_APPROVED=false` remain unchanged.
- `RESEND_WEBHOOK_SECRET`: future separately provisioned encrypted secret, never in repo.

**Do not merge the draft or close issue #130 solely because offline unit tests pass.** A successful syntax/CI check is not actual provider delivery, SQL installation, safe recovery or production readiness.

## Technical references

Resend provides Svix-signed webhook delivery and supports bounce, complaint and suppression event types: https://github.com/resend/resend-skills/blob/main/skills/resend/references/webhooks.md . Resend send idempotency is documented at https://resend.com/changelog/idempotency-keys .
