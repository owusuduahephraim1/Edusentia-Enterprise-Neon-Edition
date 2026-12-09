# Paystack Live: one owner-approved GHS 20 merchant verification

**Status: preparation only. Payment NOT initiated, charged, or verified. Production Edusentia billing remains NO-GO.**

## Authorization boundary
- One actual payment, maximum **GHS 20.00 total charged**. Do not retry a checkout after ambiguous outcome without checking its Paystack status.
- Payee: the owner's already authenticated **Nana K IT Solutions Consult** Paystack merchant.
- This is **merchant payment acceptance**, NOT a school licence, plan purchase, subscription, payment request for a new school, or a payment collected through Edusentia.
- Do not enable `BILLING_CHECKOUT_ENABLED`, `PAYSTACK_LIVE_APPROVED`, public school applicant registration, any plan or add-on price, or an existing school's financial ledger. Do not alter Nipe production records.
- No payer credentials, card data, invoice URL, transaction reference, secret keys, or verification codes in chat, GitHub commits, public logs, or screenshots.

## Simplest account-owner action, no paid browser service

Use the **upgraded Paystack v2 dashboard** at https://dashboard.paystack.com/v2/command-center.

1. Confirm the merchant name **Nana K IT Solutions Consult**, `Live mode`, and GHS.
2. In the left navigation expand **Payments**, select **Invoices**, then **Request a Payment**. If that label is absent, locate Invoices under Payments. [Official Paystack Invoices guide](https://support.paystack.com/en/articles/2130882).
3. Select **Simple Invoice**, not recurring, subscription or Product Payment Page. Send only to a private payer email you control, not to a public school address by default.
4. Set amount **GHS 20.00**, currency GHS, note `Edusentia production merchant payment verification; no school licence or recurring service`. No additional line items, taxes, tips, extra fees, or subaccount splits.
5. Review the invoice and **Send request**. Creating/sending the invoice is not the charge.
6. From the invoice email, open Paystack's hosted checkout. Verify the TOTAL payable is no more than GHS 20.00. If greater, **cancel without paying**. Authorize exactly **one payment** in Paystack only.
7. Use the Paystack Live **Payments > Transactions** and **Invoices** pages to verify one matching **successful GHS 20.00** transaction, the same invoice marked paid, and the payment link no longer accepting payment. Do not repeat a checkout while its result is pending or uncertain.
8. Report only `Invoice payment verified in Paystack Live` or `Payment not verified`, without references, payer/card information, screenshots showing private details, or financial tokens.

Paystack says its individual invoice payment link expires after completion; this makes a targeted invoice safer than a reusable public one-time Payment Page. A dashboard success alone does not prove any Edusentia webhook or licence flow.

## Optional independent API verification, restricted and read-only

`scripts/paystack-live-ghs20-readonly-proof.mjs` accepts **one already completed, external merchant** reference kept exclusively in protected environment secret storage. It only calls Paystack `GET /transaction/verify/{reference}`, never payment creation, webhooks, app APIs, refunds, or Neon.

It fails closed unless Paystack reports:
- merchant `live` domain and `status=success`;
- exactly GHS 20.00 (`amount=2000` in pesewas), matching original reference;
- no recurring plan;
- an owner-approved single-purpose read-only run.

Only if independent provider API proof is desired **after the payment**:
1. Create and protect GitHub Environment `paystack-live-verification`, restrict to `main` with owner review.
2. Store `PAYSTACK_LIVE_PILOT_SECRET_KEY` and `PAYSTACK_LIVE_PILOT_REFERENCE` there as environment secrets, **never chat or source**. The Paystack Live secret is intrinsically privileged, so delete its additional GitHub copy when this audit is finished. Do not modify the production Cloudflare Worker secret.
3. Once this reviewed audit workflow is merged to `main`, manually dispatch `.github/workflows/paystack-live-ghs20-proof.yml` with `VERIFY_EXISTING_GHS20_ONLY`; review only the non-PII success or refusal code.

The script never collects money, and it cannot conclude the entire Edusentia payments integration is ready.

## Remaining production gates after the pilot
The school billing integration remains disabled. Actual integration acceptance needs a separate authorized, bounded end-to-end test of the **Edusentia hosted checkout**, provider signed webhook, Neon billing order and event, idempotent reconciliation, platform MFA approval, and a deliberately chosen synthetic or protected school entitlement. A payment made directly using a Paystack Invoice must **not** be inserted or falsely attributed to `platform.billing_orders`. Preserve the prior Paystack sandbox evidence independently.
