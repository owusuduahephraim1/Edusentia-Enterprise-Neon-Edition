# Paystack Live: single GHS 2.00 merchant-only verification

**Authorized payment:** Exactly one Paystack Live payment of **GHS 2.00 (200 pesewas)**. The GHS 1.00 proposal was superseded because the merchant's minimum is GHS 2.00. Previous GHS 20.00 approval is also superseded.

## Merchant dashboard acceptance evidence (December 9, 2026)

The account owner provided a Paystack dashboard screenshot showing **Live mode**, exactly **GHS 2.00**, transaction status **Success**, channel **Mobile money**, and payment recorded at **11:16 AM on December 9, 2026**. This is **merchant dashboard acceptance PASS** for one payment. The screenshot contains payer identifiers; **do not commit or duplicate that screenshot or any transaction reference in this repository**. An independently authenticated Paystack API verification has not yet been executed. The private payment page was still active at the time of the last page-status screenshot; **deactivation must be verified separately**.

Production Neon platform read-only inspection after the screenshot reported **0 billing orders and 0 billing events**, consistent with this being a direct Paystack Payment Page charge outside Edusentia school checkout. No Edusentia school licence was authorized from this pilot.

**Release decision:** Paystack merchant dashboard acceptance **GO** for the one GHS 2.00 payment; full Edusentia production checkout, webhook reconciliation and school licensing **NO-GO**, pending independent evidence.

### Payment page closeout status

The account owner subsequently confirmed that the **Publish this page** switch was turned **OFF** after the successful GHS 2.00 payment. This is **owner-reported deactivation**, not independently re-read from a current Paystack page detail or API. The only available authenticated Paystack browser tab during follow-up was Transactions, so an independent inactive-page status remains unverified. Do not request any further payment, and do not republish the payment page to obtain test evidence. No payer identity, private payment reference, or checkout URL is retained here. The merchant acceptance evidence is already sufficient to close the bounded pilot, while full Edusentia production billing stays NO-GO.



## Owner action in upgraded Paystack dashboard

1. Open https://dashboard.paystack.com/v2/command-center in Live mode for Nana K IT Solutions Consult.
2. Go to **Payments → Payment pages**, and open the previously created **Edusentia Production Payment Verification** fixed-amount, non-recurring page.
3. **Edit the existing page** to a fixed amount of **GHS 2.00**. If editing is not allowed, deactivate the former GHS 20.00 page before creating a new private fixed-amount GHS 2.00 page. Do not create a second concurrently active page.
4. Confirm **both** the page listing and hosted checkout display GHS 2.00. Do not pay at GHS 1.00, GHS 20.00, or with an extra payer surcharge that would cause the total to exceed GHS 2.00.
5. Authorize **one** payment only. If Paystack says pending or an outcome is uncertain, **do not retry**; check the Transactions page for the existing attempt.
6. Once Paystack Live Transactions confirms a successful single GHS 2.00 payment, **deactivate the page** promptly to prevent additional payments. A non-recurring payment page is not inherently single-use.

Keep payment details, private references, checkout links, card data and API credentials out of chat and repository files.

## Protected read-only independent provider proof

`scripts/paystack-live-ghs2-readonly-proof.mjs` verifies an **already-completed** transaction by Paystack `GET /transaction/verify/{reference}`. It does **not** initialize or charge a payment, change Neon or Cloudflare, issue a licence, or authorize public billing. It requires exact **200 pesewas**, `GHS`, provider `live` status, transaction `success`, the matching protected reference, and no recurring plan. The GHS 1.00 and GHS 20.00 approval strings are refused.

The optional GitHub workflow `.github/workflows/paystack-live-ghs2-proof.yml` executes only with approved owner-only manual dispatch on reviewed `main`, in the `paystack-live-verification` environment. Protected secrets `PAYSTACK_LIVE_PILOT_SECRET_KEY` and `PAYSTACK_LIVE_PILOT_REFERENCE` must be configured privately if this independent API audit is chosen. Never paste them into chat or store them in GitHub source. Prefer not to duplicate a full-scope merchant key; remove any temporary copy after the audit.

## Release boundary

The external GHS 2.00 merchant payment does **not** test Edusentia's own checkout, provider-signed webhook, finance ledger or school licensing. Production prices remain unchanged; `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled` and `PAYSTACK_LIVE_APPROVED=false`. Full public commercial payments stay **NO-GO** pending separately certified end-to-end evidence.
