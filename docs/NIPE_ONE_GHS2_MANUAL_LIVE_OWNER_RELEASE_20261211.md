# Nipe School single GH₵2 Live Enterprise Academic Term checkout: owner-controlled release

Date: 11 December 2026. This runbook covers only the Nipe Live Paystack checkout and settlement lifecycle. The school owner is personally conducting any physical backup restoration; that work is not part of this release.

## Read-only facts confirmed from the actual Neon master database

- Tenant NIS-000001 is active on Professional; tenant UUID 9830da5f-6b7c-4dc4-8920-1a57bc8df242.
- The one approved master price is Enterprise Academic Term at exactly 200 pesewas in GHS (GH₵2.00), enabled. Five other plan/period prices disabled.
- Zero platform.billing_orders and zero platform.billing_events at last inspection. The paid-order authorization function exists. These are point-in-time data, not a guarantee against future changes.
- Existing code checks School System Admin role, fresh MFA, tenant identity, exact plan/period/amount, fixed request key 00000000-0000-4000-8000-000000000026, any prior payment orders, Paystack reference/currency/amount/provider status before acknowledging paid, and requires Platform Super Admin authorization and subsequent code redemption for the licence. A browser payment return never activates a licence.

## Evidence already verified

- Paystack Live API GET authentication PASSED in protected run 48625093730 attempt 2.
- Production webhook URL https://api.edusentia.com/api/billing/paystack/webhook responded to anonymous GET as expected with 405 method_not_allowed in run 48643580016.
- Frozen Worker version 429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8 was last attested at 100% traffic with checkout disabled.
- Standby diagnostic Worker 0f852a18-08da-4e16-9be2-29a47b513c55 was uploaded to Cloudflare but never served live traffic. It remains disabled.
- PR #207 added direct synthetic execution of real Nipe-only checkout logic. Run 48745413087 passed 28 tests, zero failures.
- Paystack Support did not reply to the no-charge managed-endpoint pilot request by the latest Gmail check. Therefore, a genuine Paystack-originated signed Live event is not yet proven.

## Owner-gated release workflow

The separate GitHub Actions workflow nipe-ghs2-owner-gated-live-release.yml is the ONLY payment-activation path prepared here. It does not activate on merge or push, and it does not charge money.

Owner steps after reviewing the final CI and verifying personally that any separate recovery requirement is satisfactorily handled:

1. Visit GitHub Actions in owusuduahephraim1/Edusentia-Enterprise-Neon-Edition and open Nipe single GH2 Live payment release (OWNER-APPROVED ONLY).
2. Select Run workflow, branch main. Type the exact confirmation phrase AUTHORIZE_NIPE_GHS2_ONE_CHARGE.
3. Review any GitHub environment approval for paystack-live-verification under the established protections. Do not bypass admin or reviewer gates. If sole-owner self-review protection blocks this run, it remains blocked until an appropriate independently reviewed authorization process is provided. Do not weaken protections silently.
4. The protected job must confirm the exact frozen 100% Worker, correct Cloudflare account and R2 bucket, intact student-alias hold, actual Paystack Live merchant GET authentication, cryptographic signing key format, and previously approved domain and cron configuration.
5. It builds the last-published Worker with ONLY subscription-billing.ts, types.ts and wrangler.jsonc from current main. Runs offline checkout and signature tests. It uploads a new version with exactly one-hour Nipe Live pilot flags and mode-matched Live merchant/signing secrets using official Wrangler strict mode. It refuses unexpected resource configuration or deployment changes.
6. It deploys only that exact reviewed version at 100% traffic, with pinned rollback to Worker 429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8 on a release smoke failure. It sends a harmless SYNTHETIC signed ping (never charge.success) and demands HTTP 200 with ignored:true. This tests key equivalence and live route handling but is NOT proof of Paystack-origin event delivery.
7. Successful job summary certifies only serving version and temporary checkout availability. The checkout closes automatically one hour after release, even without manual reconfiguration. Avoid deploying over an in-progress payment. Webhook processing can remain enabled for late provider retries; a manual postpayment return to disabled collection requires preserving verification for pending orders.

## The owner pays once, after a successful deployment

- Open the official school system via https://app.edusentia.com, authenticate as Nipe School System Administrator, perform MFA, and choose Upgrade Plan > Enterprise > Academic Term.
- Before selecting Pay, confirm school=Nipe International School, price=GH₵2.00 and period=Academic Term. The official system creates one fixed-key payment order and redirects to https://checkout.paystack.com. Pay exactly once.
- If a timeout, callback error, absent webhook, or ambiguous result occurs, do not start another payment. The original order must be reconciled against Paystack transaction verify and the Get-only Webhook Events API or Paystack Dashboard Event history; retain the original reference.
- A successful payment becomes paid_awaiting_approval only after Paystack server-side verification. Platform Super Admin verifies the settled payment with MFA and approves correct academic term coverage, issuing a one-time licence authorization. Nipe School System Administrator redeems it. Only then confirm Enterprise entitlement.
- A signed Paystack Live charge.success would constitute provider-origin evidence if its signature is verified on the currently serving Worker, and the corresponding provider event record, transaction verify, order status and master billing ledger all match. The synthetic signed ping by itself is not that evidence.

## Hard safety boundaries

No automated transaction initialization by this release workflow, no Paystack POST except the harmless synthetic ping to OUR endpoint, no owner money movement, no licence mutation, no schema changes, no R2 modifications, no full database restoration, and no other school checkout. The actual workflow should not be dispatched until the owner has verified and approved all applicable protected release gates. Passing synthetic tests or merely uploading a Cloudflare Worker version is not a real production Live release.

Official references:
- https://paystack.com/docs/v2/developer-tools/integration/webhooks
- https://paystack.com/docs/api/webhook-events/
- https://developers.cloudflare.com/workers/wrangler/commands/workers/
- https://developers.cloudflare.com/workers/configuration/secrets/
