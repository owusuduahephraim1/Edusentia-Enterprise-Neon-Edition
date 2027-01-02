# Ghana mobile money release notes

This candidate uses the existing four approvals and tenant-scoped ledger. Never run a live POST as a test. The candidate build disables external traffic. Production requires a separate reviewed release of the assembled Worker and matching frontend.

## Database sequence

1. As the control schema owner apply onboarding/ghana-control.sql after onboarding/master.sql. The legacy mode values create and link map to auto and manual. The review phase is pending accountant. Existing records default to MTN. The registered holder uses the same authenticated encryption as the number and PDF with separate field context. The proof operation streams the authorised copy on demand. Do not publish a document URL.
2. As the isolated ledger owner apply ghana-tenant.sql to each eligible school after install.sql, including new schools. Require both migrations before enabling setup. New reservations atomically store parent_total, platform_flat, processing_bps and generated service_charge. Orders.amount, allocations and receipts stay at the original school value. Previously reserved orders have null pricing and use the old reconciliation logic.
3. Check for pending applications and unresolved charges before switching. Take a recovery point under the existing operator procedure. No change to the application login database or subscription checkout is required.

## Operator checks

- Use the latest approved Worker assembly with this school-fees revision in place of the archived fee tree. Run node school-fees/settlements/build.mjs within the existing assembly. Check that the authenticated verify-momo route and both webhook paths are present. Retain the independent deployment gate and school allowlist. Do not publish the web files separately with the old Worker. Refresh cached checkout and setup assets together.
- PAYSTACK_SECRET_KEY must have Ghana directory, account resolution and provisioning permissions on the same merchant as SCHOOL_MOMO_SECRET. The latter remains the dedicated checkout, subaccount read-back and reconciliation credential. Confirm merchant eligibility and the exact network names, permissions and fee schedule with Paystack before activation. Use the existing webhook signing secret, vault and index keys. Never log wallet data, letters, credentials or provider responses.
- FEE_CREATE=yes enables automatic setup when merchant authorisation and the provisioning key are present. Keep FEE_ONBOARDING_SCHOOLS limited to installed institutions and retain the SCHOOL_MOMO_ENABLED and school activation checks. Add a shared edge rate limit on the verification POST in addition to the per-isolate throttle.
- Resolve on input, submission and platform review. Require independent review of the signed letter. A processing request with an uncertain create result must be checked directly in Paystack by the original approver. Recover only a matching existing code. If no destination exists, stop and request operator reconciliation. Never replay an ambiguous create.
- PLATFORM_FLAT_FEE_GHS defaults to 0.50 and PAYSTACK_FEE_RATE to 0.0195. These decimal settings support two and four places respectively. The parent reviews a server quote before checkout. A GHS 100.00 school bill becomes GHS 102.50 with GHS 2.50 retained before processing. The 50-pesewa target depends on actual provider rounding and pricing. The ceiling can add one pesewa. Compare provider fees and the actual school settlement against test evidence before public rollout.
- Verify one authorised test destination per supported network, wrong-network rejection, manual linking, cancellation, repeated callbacks, a full refund and exact net payout. A partial refund of a grossed-up order requires manual allocation review. Do not assume a parent refund is entirely school principal. Existing partial refunds keep historical rules.

## Rollback

Disable new creation and checkout first. Keep the compatible callback and settlement reader serving all outstanding quoted orders. Restore the previous web bundle only with checkout paused. Retain the additive columns, encrypted records and audit history. Do not roll back to a legacy-only verifier while quoted payments or refunds can arrive. Reconcile outstanding provider operations before resuming.
