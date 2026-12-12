# Permanent GHS Paystack: read-only post-release verification

Owner: Nana K IT Solutions Consult. Developed by Nana K IT Solutions Consult.
As of 12 December 2026, protected workflow #10 `49032503036` completed successfully:
- Serving Cloudflare Worker version **`b0182f8a-991f-440c-951c-79b1811ab51d`**, promoted at 100% traffic after protected source, price, secrets and health checks.
- Emergency original payment-disabled version **`80d5bb58-0f65-4818-8832-0a0c962b24ca`** remains pinned, not automatically serving.
- Six commercial prices remain exactly approved, pinned by SHA-256 `68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a`. Never change prices without an explicit owner-approved protected tariff release.
- The old `public-ghs-provider-evidence.mjs` intentionally requires a payment-disabled Worker for **pre-release** checks. It is NOT a current live Worker readiness check.
- The post-release source is `scripts/public-ghs-postrelease-audit.mjs`. It uses only Cloudflare GET, Neon SELECT, Paystack GET and public health GET. It verifies 100%-serving deployment and exact approved Live version rather than the most recently uploaded settings, and checks both schools' licence expiry dates. It must never issue a code, charge a payer, change an owner setting, email an applicant, reconfigure a secret or deploy a Worker.

## Paystack transaction versus merchant settlement
Frihands FEC26 has one existing paid GH₵2 Starter Academic Term order, matching a used authorization. The protected release verified genuine Paystack Live payment and a provider-origin `charge.success` event delivered with HTTP 2xx. The payout was most recently reported as `not_yet_batched`, **not bank settled**. Record the merchant receivable and reconcile Paystack payout batches to actual bank/mobile-money statements with Finance. Do not initiate another GH₵2 test payment or claim a successful bank deposit without separate bank evidence. Customer entitlement remains based on the verified payment and authorized code redemption, not on batch payout timing.

## Near-term licence review (production Neon)
- **Frihands `FEC-000004`:** active Starter `academic_term` Term 1, expires **2026-12-17 23:59:59.999 GMT**, 7 grace days. Its pilot term is short; confirm actual school calendar before any renewal. A draft/approval, if warranted, is not a payment and does not automatically renew the licence.
- **Nipe `NIS-000001`:** active Professional `academic_term` Term 1, expires **2026-12-18 23:59:59.999 GMT**, no grace days. A separate **paid Enterprise Term 2** authorization for 2026-12-19 through 2027-04-18 has status `issued`, but its one-time code expires on **2026-12-14 at 10:17:11 GMT**, before the future coverage starts. This authorization is NOT yet redeemed and does NOT upgrade Nipe automatically. The backend's protected paid-code reissuance path checks the coverage window, so use the Platform Super Administrator's authenticated MFA-guarded **reissue** action within the permitted coverage window (not before the later 72-hour window), without charging the school again. Confirm the intended Enterprise plan and term dates before reissuing. Do not expose a raw code in GitHub logs or send it to an unverified recipient. Do not auto-update Nipe's active licence.

## How to check the live system
Use `.github/workflows/public-ghs-provider-readonly-audit.yml`, now named **Permanent public GHS post-release billing audit (READ ONLY)**. An owner dispatch on `main` uses `AUDIT_PUBLIC_GHS_POSTRELEASE_READONLY` and the existing `paystack-live-verification` protected environment. The job reads exact Cloudflare deployment version and compares all live binding descriptors with the pinned payment-off baseline. It checks registered prices, the existing Frihands Paystack transaction and real delivered event, and near-term expiry statuses, and performs anonymous-access negative health checks.

The pre-release workflow has already launched an old waiting run `49032024646` that captures the previous payment-disabled audit code. It must NOT be approved or mistaken for a post-release audit; cancel it in GitHub Actions if still waiting, or disregard its stale outcome. After this revision merges, the new protected **post-release** audit triggers separately and needs approval. Never rerun old workflow runs against a different Worker state.

## Operational acceptance that remains outside automated source checks
- A real new school's independently approved onboarding/payment-code journey is not yet a second production acceptance sample; do not create synthetic live transactions with real money.
- Paystack payouts and their bank settlement require Finance reconciliation until resolved.
- No automatic bank credit, statutory receipt/invoice issuance, refunds, disputes, or licence renewal is claimed. Each remains under existing owner/Finance review and authorised platform admin MFA.
- Emergency disable of customer payments uses the separately protected `public-ghs-owner-emergency-close.yml`, not a manual modification to shared Worker settings. Do not invoke rollback unless a real security/operational incident requires it.
