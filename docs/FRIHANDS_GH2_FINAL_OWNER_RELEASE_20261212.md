# Frihands GH₵2 Live payment: protected production release and closure

Date: December 12, 2026. Release scope: one approved Frihands Educational Complex tenant `FEC-000004` / `FEC26`, Starter Academic Term, GHS 2.00 (200 pesewas). This is a controlled real-money pilot price, **not public pricing**.

## Already independently verified

- Production Neon is branch `br-billowing-sun-b5jctvmk`, master `edusentia`. The paid-activation invariant `0025p` is installed.
- FEC26 is `isolated_ready` and `pending_activation`, with zero billing orders or authorizations before the pilot.
- Nipe International School's existing licence remains active and its records, R2 objects, tenant database, and payments are outside this pilot.
- One-applicant login/MFA and Cloudflare Worker access gate verified. Baseline #2 pinned serving Worker version `80d5bb58-0f65-4818-8832-0a0c962b24ca` at 100%.
- Live Paystack GET authentication and protected webhook signing secret format passed; real provider-origin signed `charge.success` has **NOT** been verified.
- PRs #265, #266, and #267 supply FEC scope, read-only baseline, and exact frozen applicant source dry run. New protected release and emergency-close workflows are prepared by PR #268.

## Separation of responsibilities

1. **Owner-protected GitHub release:** can open a one-hour checkout opportunity for exactly FEC26. It never initializes Paystack checkout or collects money itself.
2. **Authenticated Frihands School Administrator:** signs in with MFA and intentionally clicks **Proceed to secure payment** once. They authorize a real GH₵2 transaction through Paystack.
3. **Paystack and server-side reconciliation:** must produce one genuine provider-origin payment, correct live domain/status, GHS 200, exact reference, and signed webhook or independently equivalent verification. CI-generated HMAC ping is a nonpayment diagnostic and not evidence of provider delivery.
4. **Platform Super Administrator:** reviews the paid order, approves a correct academic-term coverage window, issues a one-time activation code. Frihands redeems it, after which the academic modules are verified under licence. No successful payment should bypass this authorization.
5. **Owner-protected payment window closure:** always returns to the exact payment-off baseline after one completed order or when the window expires, without touching licenced tenant records.

## Exact release gate

Action: [Frihands FEC26 GH2 single Live checkout (OWNER-PROTECTED)](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/workflows/frihands-gh2-owner-live-release.yml).

Select `main`, type `AUTHORIZE_FEC26_GH2_ONE_PAYMENT_WINDOW`, run the workflow and approve `paystack-live-verification` if GitHub requests approval.

Mandatory pre-release checks, all fail closed:

- Verify owner/repository/branch/commit identity, 100%-serving original version, applicant access and disabled checkout.
- Read-only master confirms exactly one FEC tenant, Starter Academic Term, correct GHS 200 price, zero previous orders/authorizations, Nipe unchanged, invariant installed.
- Authenticate merchant through Live Paystack GET only, without any charge.
- Build original frozen applicant Worker and require SHA-256 equality between its compiled JavaScript and the authenticated **actual serving Cloudflare version module** read from `GET /versions/:version?include=modules`. If Cloudflare cannot disclose the module or the fingerprints disagree, STOP with no upload and no payment.
- Build reviewed frozen payment candidate with exactly three modified files; run checked checkout/webhook synthetics.
- At zero traffic, upload a distinct version with GHS2 FEC-only mode, short expiry (at most one hour), existing R2/cron identity, protected Live merchant key and separate webhook secret.
- Reverify original still serves 100%, inspect inactive candidate scope, expiry, R2 and secret descriptors, then switch one version to 100% traffic.
- Verify live health, anonymous applicant-session rejection, 100% candidate traffic and signed **synthetic nonpayment** diagnostic. On any failure after promotion attempt, immediately restore the pinned original 100% and verify health. An unverified rollback is a critical operational incident.
- A passing workflow returns `FEC_GH2_PAYMENT_WINDOW_SERVING`. **This is not a paid receipt**. No customer details or secret values should be printed in GitHub logs.

**Do not assume green PR CI means that Cloudflare's real baseline module parity passed.** The protected production job alone evaluates the actual serving module.

## Real purchase acceptance

After release success (within its short window):

- School Administrator opens [FEC26 school workspace](https://app.edusentia.com/?school=FEC26), completes AAL2 MFA, selects Starter/Academic Term, and checks the approved GH₵2 pilot quote.
- Initiate **only one** Paystack checkout, without changing tenant, plan, duration or amount.
- Owner validates one reference and genuine Paystack successful transaction. No successful payment should require a second checkout attempt.
- Platform Super Administrator verifies payment settlement and authorizes accurate licence dates, then issues the code and confirms one-time redemption. Verify school academic modules open and Nipe's records/payment untouched.
- If there is uncertainty about the provider result, **reconcile the original order/reference** rather than creating another payment.

## Exact close or emergency rollback gate

Action: [Frihands FEC26 GH2 close Live window (OWNER-PROTECTED)](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/workflows/frihands-gh2-close-live-window.yml).

Select `main`, type `RESTORE_FEC26_ORIGINAL_PAYMENT_OFF_WORKER`, run and approve the protected environment if requested.

This refuses an unrelated serving Worker or other school billing scope. It restores `80d5bb58-0f65-4818-8832-0a0c962b24ca` at 100% and verifies API health. If already original, it is a safe no-op. It does not reverse successful transactions, license dates or school records.

Autoexpiry prevents further new checkout in the temporary code but is **not equivalent to restoring the original Worker**. Run protected closure after settlement or expiry.

## Remaining broader production restrictions

- No live public subscription catalogue/pricing approval; GH₵2 is not general commercial pricing.
- Do not activate the unrelated permanent student-alias feature, and do not redeploy current `main` Worker through the blocked general path.
- A successful no-charge signed synthetic ping cannot certify Paystack-origin delivery.
- Final real payment, signed event/provider reconciliation, one-time licence issuance/redemption and post-payment closure must each be verified using independent production evidence.
- Production Nipe student count remains 58; its database and licence must not be changed by the FEC26 pilot.
