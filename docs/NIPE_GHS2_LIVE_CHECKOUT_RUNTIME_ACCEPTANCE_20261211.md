# Nipe Live GH₵2 Enterprise Academic Term payment readiness, 11 December 2026

**Purpose:** Validate one Nipe School Professional-to-Enterprise Academic Term purchase. The owner will personally initiate one payment after a separate protected Live release. The owner is handling physical restoration independently; no database recovery actions are performed here.

## Read-only production database facts

- Tenant code: NIS-000001, active, current plan professional. School tenant UUID 9830da5f-6b7c-4dc4-8920-1a57bc8df242.
- One enabled upgrade price: enterprise + academic_term + 200 minor units + GHS, exactly GH₵2.00. Other five prices disabled.
- Zero existing platform.billing_orders and zero platform.billing_events.
- Master database function platform.issue_paid_order_authorization exists. A separate existing authorization record does not prove payment for this upgrade.

## Existing checkout safety constraints

The actual Worker code restricts Live checkout to active NIS-000001, Enterprise Academic Term, amount exactly 200 pesewas, MFA-verified School System Administrator (assurance level 2), 24-hour Live checkout expiry, an explicit owner pilot scope, a Live API key and signed-webhook verification. It uses one fixed per-tenant idempotency key, refuses further orders, verifies amount/currency/reference/domain/status against Paystack, and does not activate a licence on browser return. Platform Super Admin must separately reverify paid status and authorize an activation code, which the School Administrator redeems.

The new executable behavioral test tests/nipe-live-ghs2-checkout-behavior.test.mjs runs the real School Billing checkout handler with an in-memory master ledger and stub provider. It tests unauthorized schools, wrong amount and plan, missing MFA, expired payment flags, repeated checkout and exact one-order 200-unit initialization. No real payment requests or database writes occur.

## Release evidence and remaining requirements

- Protected Paystack Live API GET authentication succeeded in run 48625093730 attempt 2.
- The actual public legacy webhook URL is https://api.edusentia.com/api/billing/paystack/webhook. Last GET-only production check returned HTTP 405, as expected.
- Original production Worker 429af7c9-7a9a-4d89-ab2f-ddf6e0d491f8 was last attested at 100% traffic. Signed-ping diagnostic-only candidate 0f852a18-08da-4e16-9be2-29a47b513c55 remains uploaded only at 0% traffic with checkout disabled.
- No genuine Paystack-origin Live signed webhook delivery has been proven. Paystack Support request sent on 10 December; no response yet at the latest Gmail check. A pilot-only modern endpoints ping cannot be invented without a registered endpoint ID.
- Before collecting GH₵2, the serving billing-only Worker must be intentionally deployed with the correct mode-matched Live merchant/signing secrets, pinned rollback version, scoped and expiring Nipe-only flags and a user-visible Paystack hosted checkout flow, without unrelated student-alias migrations or other-school checkout. The first owner-initiated Live payment would then produce the first genuine charge.success event if no provider-generated no-charge ping is available. Its delivery must be verified independently, with original-order reconciliation and no duplicate payment requests.
- Paystack receipt or browser callback alone does not activate Enterprise. Owner must complete MFA Super Admin authorization and School Administrator code redemption after authoritative Paystack verification.

**Decision:** All offline logic checks are allowed. No checkout or live payment has been enabled or initiated by this work. The user cannot be instructed that payment is currently ready until the protected serving Worker deployment, binding verification and one-order Live acceptance are complete.
