# Frihands one GH₵2 genuine Live Paystack pilot: preparation and explicit transaction hold

**Preparation date:** December 12, 2026. **Owner:** `owusuduahephraim1`.
**School:** Frihands Educational Complex (`FEC-000004`, public code `FEC26`).
**Production Neon tenant ID:** `58778ba5-2de6-4c03-83ac-53eff96e2f8a`.
**Plan:** Starter, Academic Term. **Test amount:** GHS 2.00 = 200 pesewas. This is a **real merchant pilot**, not the final advertised public subscription fee.

## Acceptance evidence already collected

- Production applicant identity, password transfer, administrator MFA session, separate tenant database and Nipe isolation have been independently checked.
- Production master licence invariant `0025p_paid_license_provisioning_invariant` installed and read back. Frihands remains `pending_activation` and `isolated_ready`.
- The Frihands tenant has exactly **zero prior billing orders and authorizations** at initial preparation. Existing Nipe licences and payment records are preserved.
- Production Pages deployment #42 and the independent release asset validation passed; while checkout is disabled the plan UI shows **Price pending approval** rather than displaying restricted GH₵2 pilot amounts.
- Only the exact verified FEC UUID, tenant code and public school code may use the new `fec-starter-term-ghs2-v1` scope. Existing `nis-enterprise-term-ghs2-v1` is **not** widened.
- For merchant status and webhooks: Paystack live authentication is checked through GET-only provider calls; only a genuinely provider-origin signed `charge.success` corroborated with server-side Paystack `/transaction/verify/:reference` may advance a payment. A synthetic HMAC ping is not real-money proof.

## Guard design

The source Worker remains disabled in `worker/wrangler.jsonc`:
`BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`, `PAYSTACK_LIVE_PILOT_SCOPE=disabled`, and no live pilot expiry.

The new billing logic adds exactly one additional **mutually exclusive** pilot scope:
`fec-starter-term-ghs2-v1`, with a 24-hour absolute maximum expiry. A later owner-controlled rollout should use a shorter window (approximately one hour), and must NOT enable the general public commercial release.

A valid FEC checkout requires all of:
- School System Administrator session and MFA assurance level 2.
- Authenticated tenant ID `58778ba5-2de6-4c03-83ac-53eff96e2f8a`.
- Matching canonical tenant code `FEC-000004` and public code `FEC26`, an active and `isolated_ready` Starter school, `requires_paid_activation=true`, `license_status=pending_activation`.
- Exactly **Starter Academic Term**, and a separate enabled server-side GHS price of **200 pesewas**.
- An approved, short-expiry Live Paystack scope, valid `sk_live_` merchant key, `whsec_` webhook signing secret, and all independent live-approval flags.
- Single fixed per-tenant idempotency key `00000000-0000-4000-8000-000000000028`, unique in the master database, plus a hard refusal if *any* earlier FEC payment order exists. Ambiguous provider responses are reconciled by their **original reference**, never replaced by a second checkout.
- Matching real `charge.success`, Paystack `domain=live`, `status=success`, `amount=200`, currency `GHS`, and exact server-side reference before marking the order paid. A Super Administrator later confirms settlement again before issuing a **one-time** activation code; redeeming the code is distinct from the payment.

Other schools, Nipe, higher plans, academic-year purchases, disabled/stale release flags, different amounts and non-MFA sessions are denied. An ordinary pending application, browser callback, or signed synthetic message cannot activate a licence.

## Non-charge preparation workflow

`.github/workflows/frihands-ghs2-live-pilot-preparation.yml`

1. **Pull request:** Synthetic Worker handler, Nipe non-regression, payment webhook, and read-only preflight contracts. Run only `wrangler deploy --dry-run`, without an upload.
2. **After merge:** Manually dispatch `CHECK_FRIHANDS_GH2_PREPARATION` from `main`. The **paystack-live-verification** environment requires explicit GitHub approval. The job queries the exact direct production Neon master (SELECT only), authenticates Live Paystack via GET only, and inspects current Cloudflare Worker bindings via GET only. It **never deploys checkout or initializes a transaction**.
3. No secret is printed. Use existing protected secrets `EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL`, `PAYSTACK_LIVE_PILOT_SECRET_KEY`, `PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET`, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. Expected decision: **FEC_GH2_LIVE_PREPARATION_READY**. This is readiness for *owner authorization*, not authorization to charge.

## Explicit release and real-payment hold

**STOP HERE until the owner authorizes a genuine GHS 2.00 charge in a new, explicit message.**

The subsequent live release must still inspect and pin the actual serving Cloudflare Worker bundle, verify no unrelated or unreleased Student Alias code changes, preserve existing applicant access and R2/crons/other bindings, and have a tested, independently attested rollback to its exact prior serving version. It must separately authorize any short-lived FEC-only payment window under GitHub environment protection. No public checkout, Nipe change, or new tenant is part of this pilot.

At that time:
1. Owner explicitly approves the real-money transaction and single FEC checkout; verify the intended coverage dates and GH₵2 pilot is not confused with public pricing.
2. A separately reviewed protected rollout opens only FEC26 Starter Term checkout, with automatic expiry and emergency rollback.
3. The authenticated Frihands School Administrator with MFA manually starts **one** provider transaction and pays GH₵2. No backend automation or CI job initiates the debit.
4. Independently reconcile Paystack provider transaction, webhook signature/source, amount, currency, tenant order reference, and duplicate/reversal behavior.
5. Platform Super Administrator approves the correct academic licence window and issues a single code; Frihands redeems it, observes `active` and can reach its licensed academic workflows.
6. Verify Nipe and all other tenants unchanged, previous Frihands order still unique, then disable the pilot payment window and remove temporary Live flags.
7. Public pricing, public commercial activation, and general checkout remain **separate** owner approvals.

If the production Worker source cannot be pinned to the exact deployed version, **do not deploy**. Green tests on GitHub alone do not prove the live serving deployment or signed provider-origin webhook.
