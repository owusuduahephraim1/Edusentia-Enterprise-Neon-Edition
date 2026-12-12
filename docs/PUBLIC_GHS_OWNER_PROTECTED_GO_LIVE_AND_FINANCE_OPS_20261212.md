# Permanent public Ghana cedi billing: owner-protected release and financial operations

**Project:** Edusentia Enterprise Neon Edition, developed by Nana K IT Solutions Consult.
**Date:** 12 December 2026. **Status:** implementation proposal with independent protected release pending.

## Owner-approved tariffs

An earlier owner instruction approved these public amounts, not just pilot pricing:

| Plan | Academic Term | Academic Year |
|---|---:|---:|
| Starter | GH₵2.00 | GH₵5.00 |
| Professional | GH₵2.00 | GH₵10.00 |
| Enterprise | GH₵2.00 | GH₵20.00 |

All figures are GHS; transaction initialization uses integer pesewas.
Approved canonical JSON:
`[["starter","academic_term",200],["starter","academic_year",500],["professional","academic_term",200],["professional","academic_year",1000],["enterprise","academic_term",200],["enterprise","academic_year",2000]]`
SHA-256: `68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a`.

Do not silently replace with market-rate estimates. A future price change requires an explicit owner decision, a matching master Neon price update, new SHA-256 release and protected Worker promotion. Browser-submitted amount never determines the price.

## Invariants preserved

- Frihands (`FEC-000004`, public `FEC26`) already has one successful genuine GH₵2 Starter Academic Term order, one used code, active licence expiring 17 December 2026. This release does not change its purchase or term dates.
- Nipe (`NIS-000001`) retains Professional licence and all existing production school, R2 and payment records. Its other outstanding activation code is not auto-redeemed.
- Future schools need verified self-service registration, approved provisioning to `isolated_ready`, their own MFA-verified School System Administrator, and a valid approved price. Public checkout cannot activate a tenant; Platform Super Administrator must reverify payment and issue a single-use code.
- The original protected payment-disabled serving Worker `80d5bb58-0f65-4818-8832-0a0c962b24ca` is the exact rollback target. Do not redeploy full current `main` Worker, which contains independently unreleased work.

## Automatic owner-protected read-only Paystack evidence

A second workflow, `.github/workflows/public-ghs-provider-readonly-audit.yml`, triggers on an owner merge to `main` affecting the audit files. It uses the protected `paystack-live-verification` environment to check real Paystack-origin delivery, current payout status, all six approved price rows and preserved school licences using GET/SELECT only. It may await a GitHub environment reviewer. A successful read-only audit is not permission for live traffic promotion.

## Production Worker configuration attestation after FEC pilot closure

Cloudflare's generic `/workers/scripts/<name>/settings` can show settings for the latest uploaded **inactive** Worker version. It is not trustworthy evidence that the version actually handling traffic has billing on or off. The protected Paystack readiness audit must perform Cloudflare GET-only deployment discovery, resolve the one version serving exactly 100%, read that exact version's bindings and protected secret-name inventory, and verify the same deployment ID is still serving after the read. At the end of the Frihands pilot, the approved payment-off rollback version is `80d5bb58-0f65-4818-8832-0a0c962b24ca`. An unexpected serving version, split traffic, missing secret descriptors, active diagnostic, or altered payment flag blocks release. Do not rewrite Cloudflare settings or disable customer payments in response to a misleading nonserving configuration report.

## Owner-protected release

Workflow: `.github/workflows/public-ghs-owner-live-release.yml`.
Use branch `main`, the exact confirmation `AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE` and a **checked** `payout_pending_acknowledged` confirmation on an owner-dispatched run. Protected environment: `paystack-live-verification`. This confirmation acknowledges that a verified customer payment may remain a merchant receivable pending payout; it does **not** claim settlement or prove bank receipt.

The release must automatically fail closed unless:
1. Independent synthetic tests and Wrangler candidate dry run pass, including full public applicant email-verification code and six-price SHA lock.
2. Current owner branch HEAD is exact main, Cloudflare serving Worker is the pinned original 100% and public checkout is disabled.
3. Production Neon is the exact owner connection on `br-billowing-sun-b5jctvmk`, and all six master GHS prices match the owner-approved hash. FEC's genuine live order and used authorization, Nipe's licence, and the paid activation invariant are intact.
4. GET-only Paystack transaction verification matches the FEC reference, provider transaction ID, GHS 200, success status and live merchant. The Paystack Webhook Events API shows a genuine `charge.success`, delivered 2xx to exactly `https://api.edusentia.com/api/billing/paystack/webhook` with matching transaction ID and reference. Synthetic HMAC probes and email receipts alone are not substitutes.
5. GET-only Paystack Settlements API reports the FEC payout truthfully as `provider_settled`, `provider_pending`, or `not_yet_batched`. A **failed or unrecognized** provider payout stops the release. A verified paid transaction with a genuine delivered Paystack-origin webhook may proceed while its merchant payout remains pending **only** after the owner expressly checks the pending-payout acknowledgment in the protected release. This is a financial policy decision, not proof of bank settlement. Bank-account credit remains a separate accounting attestation. Paystack Ghana bank payouts have a GH₵50 minimum, while mobile-money payouts have no minimum. The GH₵2 pilot may therefore never settle alone to a bank account. Official source: https://paystack.com/gh/pricing
6. The original compiled JavaScript bytes match the serving Cloudflare module SHA-256. An exact three-file overlay (billing, Env types, payment-OFF Wrangler source) compiles in the frozen production base, while its original full public applicant handler is preserved unmodified. No student-alias changes are included.
7. Version upload occurs at **zero traffic**, with secret descriptors, production R2, routes, cron, applicant/session policy, signing mode and approved price hash rechecked. Original must still serve 100% before promotion.
8. One protected 100% promotion occurs. API health, anonymous-access rejection, secure webhook GET restriction, and serving version are rechecked. Any post-promotion failure must restore the pinned original at 100% or report a critical rollback incident.

**No charge is generated by GitHub.** Each school's verified System Administrator explicitly initiates their own checkout; an authorization code is separately issued by Platform Super Administrator.

## Financial and support operations

**Payment ledger:** Edusentia's `platform.billing_orders` and `platform.billing_events` record what the server verified. Do not treat a browser redirect or payer email as settlement. Reconcile every new paid order against Paystack GET verification using reference, amount, currency, provider ID, live mode and status. Investigate unmatched or duplicate references and preserve original idempotency keys; never instruct a payer to pay again while an attempt is ambiguous.

**Webhook delivery:** Monitor Paystack's live Dashboard > Developers > Webhooks, filter to `charge.success`, verify 2xx deliveries. For failed events, inspect endpoint signing mode, payload and response before an owner-authorized resend. Paystack may retry delivery automatically. Logging should contain only minimal opaque IDs/status, never full payment instrument details, secrets, or payload dumps.

**Settlement:** Daily, reconcile Paystack GET `/settlement` and `/settlement/:id/transactions` with paid internal orders and merchant net fees; identify not-yet-batched vs pending vs successful Paystack payout. Independently match the bank statement before marking bank receipt certified. Record any net-fee difference and investigate missing settlement. A fresh late-night card payment may be paid but not yet bank-settled; this is not a failed school licence.

**Receipts and invoices:** The verified Paystack receipt is transaction evidence. The Platform Finance operator should issue a corresponding Edusentia business receipt with plan, academic period, school, reference, date, amount and tax treatment approved by the business accountant. Do not present a basic payment callback as a statutory tax invoice. Keep sensitive personal details out of shared reports.

**Refunds and disputes:** Maintain an operator-reviewed case keyed to the original order. On `refund.*` or `charge.dispute.*`, inspect Paystack merchant evidence, transaction state, licence history and business terms. Freeze new code approvals/replacements for a reversed or unsettled payment, avoid automatic deletion of school records and learner history, and require explicit Platform Finance approval before Paystack refund actions or paid-entitlement changes. Preserve audit and customer communications. The existing reconciliation report flags `refunded` or `disputed` orders with used authorizations as critical; it does not automatically reverse licences. Automatic refund initiation, tax invoices and post-activation dispute adjudication are **not implemented by this release**.

**Renewals:** Use the existing Renewal Management Centre to review licence expiries and actual approved term dates. School administrators renew by selecting an approved period and paying under a fresh idempotent order. Platform Super Administrator sets accurate dates and issues the single-use code. Do not automatically debit cards or Mobile Money.

## Emergency recovery

Workflow: `.github/workflows/public-ghs-owner-emergency-close.yml`.
Select `main`, enter `RESTORE_PUBLIC_GHS_ORIGINAL_PAYMENT_OFF_WORKER`, and approve the protected environment. This refuses a changed/unrecognized Worker, restores the pinned original at 100% and verifies API health. It does **not** revoke licences, refund successful orders or modify Nipe/Frihands data.

## Evidence versus claims

- PR CI success certifies source/tests only. It is not live deployment.
- The real Paystack-origin webhook is a hard release gate. A provider payout may be pending because Paystack's Ghana bank minimum is GH₵50. That is not proof of a failed GH₵2 customer payment. It requires an explicit owner acknowledgment and continued reconciliation, and must **never** be called settled or bank-received. Failed/unrecognized payout records remain a blocker. Do not make another GH₵2 payment to force settlement.
- The production state must be verified from Cloudflare after a successful owner-protected promotion. Do not claim public billing active from a merged PR or a green synthetic test.
- Full bank settlement, statutory invoicing, and live refunds/disputes require ongoing merchant accounting and operator oversight. No automation can prove bank statement receipt without that evidence.
