# Paystack Live pilot: exact GHS 1.00, one payment

**Current authorization:** ONE payment, exactly **GHS 1.00** (100 pesewas), superseding the earlier GHS 2.00 and GHS 20.00 pilot approvals. **No live payment has been verified in this workflow.** The commercial Edusentia billing release remains NO-GO.

## Actual Paystack account-owner workflow

The owner already created the **Edusentia Production Payment Verification** one-time page in the upgraded Paystack Live dashboard at https://dashboard.paystack.com/v2/command-center, originally with a fixed GHS 20.00 amount. Do NOT pay the original amount or an intermediate GHS 2.00 amount.

1. In the dashboard select **Payments → Payment pages**, then open **Edusentia Production Payment Verification** and choose **Edit**. Official guidance: https://support.paystack.com/en/articles/2132546
2. Keep the one-time page, description and **fixed amount** setting, but replace **GHS 20.00** with **GHS 1.00**. Save.
3. Confirm both the payment-page list and the hosted checkout display **GHS 1.00**. If edit is unavailable, **deactivate the GHS 20 page first**, then create a replacement non-recurring fixed-GHS-1 page, keeping the link private.
4. Never change school plan prices, add-ons, licences, or public Edusentia billing switches to facilitate this pilot.
5. Authorize **one** GHS 1.00 payment through Paystack only after confirming the final amount payable including any customer surcharges is **at most GHS 1.00**. If greater or uncertain, stop without payment.
6. If the provider response is delayed/pending, **do not retry**. Check Transactions first for one matching paid transaction.
7. After a verified Paystack Live **Success**, immediately **deactivate** the one-time payment page. A one-time Paystack Payment Page is non-recurring, not necessarily single-use.
8. Share only whether Paystack reports **Success**, **Pending**, or **Failed**. Never share API keys, private transaction references, payer/card details, verification codes, or a payment URL.

## Independent optional read-only provider proof

The isolated review script `scripts/paystack-live-ghs1-readonly-proof.mjs` enforces **GHS 1.00**, **not GHS 20.00**. It uses Paystack **GET** `/transaction/verify/{reference}`, and never initializes a transaction, sends a webhook, writes to Neon, or activates a school.

It rejects:
- a payment amount other than **100 pesewas**;
- a transaction not in Paystack **Live** mode or not marked `success`;
- wrong currency/reference or a recurring plan;
- the superseded GHS 2 and GHS 20 read-only approval strings;
- any public logs of customer identity, reference, authorization or card information.

A protected GitHub Environment `paystack-live-verification` must be restricted to `main` with owner approval. The owner, **only after payment**, may privately store `PAYSTACK_LIVE_PILOT_SECRET_KEY` and `PAYSTACK_LIVE_PILOT_REFERENCE` as GitHub environment secrets. Avoid duplicating a highly privileged live API key where possible; promptly rotate/remove any temporary copy after the audit. The manually dispatched read-only workflow only runs after reviewed publication to `main`; select `VERIFY_EXISTING_GHS1_ONLY`.

## Certification boundary

Successful GHS 1 merchant payment confirms Paystack merchant acceptance only. It does NOT prove Edusentia production hosted checkout, webhook delivery, billing ledger reconciliation, school subscription provisioning, authorization or academic service recovery. Keep `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`, and all production school subscription price rows untouched. The full commercial release remains NO-GO until separately verified end to end.
