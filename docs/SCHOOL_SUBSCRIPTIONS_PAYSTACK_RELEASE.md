# Edusentia school subscription billing: protected release checklist

## Scope staged in feature PR
- School System Administrators choose Starter, Professional or Enterprise and either Academic Term or Academic Year.
- Prices are read from the **master** Neon control plane, in GHS minor units (pesewas). No invented/default prices are seeded.
- The secured Cloudflare Worker initializes Paystack hosted checkout with an explicit callback URL restricted to the requesting approved Edusentia application origin (GitHub Pages path, Cloudflare Pages, or app.edusentia.com). The `payment-return.html` page hides the callback reference from the URL and verifies provider status using the school administrator's authenticated session; the redirect itself **never proves payment**. Card/Mobile Money options depend on merchant-enabled Ghana channels.
- A signed Paystack webhook (modern timestamped `Paystack-Signature` with dashboard `whsec_` secret, or the deprecated `X-Paystack-Signature` authenticated with the API secret key) and an authenticated manual verification path confirm reference, amount, currency and provider-success status. Payment status never directly toggles tenant features.
- Verified purchases await MFA-backed Platform Super Admin approval and a one-time licence code. Activation uses the existing protected School System Administrator endpoint.
- **Provider settlement is checked again at Super Admin approval and code replacement**. An order must still have a successful, amount-and-reference-matched Paystack transaction; reversed, pending-refund, failed or mismatched provider statuses block new code issuance and create an audit entry. This is a conservative safety check, not a complete refund/dispute accounting workflow.
- The checkout recovery process is intentionally conservative. If the provider initialization response is lost, the original school order reference remains in `initiating` status and can be verified again with Paystack; the school is not encouraged to pay twice. The Super Admin billing register includes **Recheck provider** for pending or ambiguous orders.
- A verified paid purchase with an unused activation code may be replaced using the **Replace unused code** control. The old code is revoked and a replacement issued in one database transaction, with a required reason and no new charge. Reissue is restricted to three replacements per order per rolling 24 hours and blocked if the code has been claimed, used or deliberately revoked.
- School and platform consoles show purchase history, authorizations, pricing and relevant status.

## Production enablement gates (all required)
1. Confirm a fresh verified master Neon backup and a synthetic-tenant acceptance environment. **Never** run a checkout test against a real school's sensitive production records.
2. Apply `database/migrations/0025g_platform_subscription_billing.sql` to the **master** control-plane database via the protected production migration workflow; verify roles, checks, indexing and the newly created function. Do not run this master-only schema change on school databases.
3. Configure Paystack in **test mode** with the organization's verified merchant account. Add the Cloudflare Worker callback URL `https://<worker-host>/api/billing/paystack/webhook` in Paystack's dashboard.
4. Store `PAYSTACK_SECRET_KEY` (API key) and `PAYSTACK_WEBHOOK_SECRET` (distinct `whsec_` webhook signing secret) in protected Cloudflare Worker secrets via approved GitHub Actions. These are different secrets and must not be substituted for each other. Never put credentials in Git commits, Pages settings, HTML, logs or client JavaScript.
5. Collection has **three independent switches** and must remain disabled until approved:
   - Default (both production and staging): `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`.
   - Sandbox-only checkout: set `PAYSTACK_MODE=test`, supply a merchant `sk_test_...` API secret and distinct `whsec_...` signing secret through secure Worker secret bindings, then explicitly set `BILLING_CHECKOUT_ENABLED=true` **after** installing the master migration and approving GHS test prices. Do not use real cards or live Mobile Money accounts for synthetic acceptance.
   - Live production checkout: requires `PAYSTACK_MODE=live`, `PAYSTACK_LIVE_APPROVED=true`, a genuine `sk_live_...` API secret, a separate live `whsec_...` signing secret, approved GHS prices, `BILLING_CHECKOUT_ENABLED=true`, and a separately authorized release. A test-mode API key cannot pass the live-mode gate. Never commit secret values to source control.
6. From the Platform Super Admin Licensing screen, configure the six authorized GHS prices (three plans x two licence periods), and explicitly enable only approved combinations. A price without approval remains disabled.
7. Verify synthetic checkout end-to-end, including Paystack's hosted callback to the correct approved application origin, administrator-session expiration on return, verified paid versus pending statuses, duplicate webhook delivery, delayed webhooks, client retry, incorrect amount/reference, failed or abandoned payments, purchased-plan downgrade denial, plan activation, two-tenant isolation and code replay rejection.
8. Confirm academic calendar coverage dates at approval. Licence period dates do not automatically follow the paid term/year until the Platform Super Admin validates them in the authorization form.
9. Establish payment refund/dispute policy, receipts, refund processing and accounting reconciliation before public billing launch.
10. Connect an approved, licensed WhatsApp Business messaging provider and/or SMS gateway, verify school contact permissions and template policies, then add a tested outbound message dispatcher. **Messaging delivery is currently manual**. The Super Admin console offers supervised WhatsApp and SMS composer links with a required verified E.164 recipient, but the administrator must actually send from the messaging app. Automatic SMS/WhatsApp dispatch is not present.

## Boundaries
- No real charge occurs unless the merchant keys, checkout switch, authorized price and MFA school admin are all present.
- Webhook signatures prove sender authenticity. A successful Paystack provider verification, matching server-priced amount, currency and reference, proves the payment outcome.
- Paid does not mean entitled. The plan stays unchanged until the paid-order approval code is redeemed by the school.
- Payment provider timeouts are ambiguous. Preserve and reconcile the original reference instead of marking an unconfirmed request as terminally failed. If Paystack cannot locate a reference, investigate and reconcile before requesting any second payment.
- **Code recovery is never a payment operation.** A replacement invalidates the unused authorization, keeps the original approved school plan, term/year and coverage dates, and creates an audit event. Claimed or used codes cannot be replaced through this flow.
- Existing Enterprise and Professional accounts cannot purchase a lower-tier plan with this checkout.
- Additional independent feature add-ons, recurring Ghana Mobile Money deductions, automated SMS/WhatsApp delivery, automatic refunds and tax invoices are **not yet implemented**. Do not advertise them as available.
- A passing typecheck alone is insufficient for production authorization: the protected SQL migration, approval workflow, provider sandbox acceptance, Cloudflare deployment and real calendar verification are separate release requirements.
- The payment-return screen is a **view and authenticated verification only**, not a receipt, bank confirmation, licence activation or payment provider of record. Actual receipts, settlement reconciliation and refund/dispute handling require separate approval before live collections.

## Official integration documentation
- https://paystack.com/docs/v2/api/transaction
- https://paystack.com/docs/v2/developer-tools/integration/webhooks
- https://paystack.com/docs/payments/webhooks/
- https://paystack.com/docs/v2/gh/payments/channels/mobile-money
