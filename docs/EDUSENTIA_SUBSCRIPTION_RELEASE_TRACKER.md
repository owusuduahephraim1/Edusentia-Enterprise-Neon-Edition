# Edusentia commercial subscription release tracker
Updated 2026-12-04. This is an **incomplete protected development branch**, not permission to collect real funds.

## 1. Synthetic school, MFA admin and assigned teacher
- **Done in isolated QA only:** 135 certified school migrations; QA master now has 33 migrations and a single synthetic registration-control record in `provisioning` status. Code: `QA_EDUSENTIA_BILLING`. Zero real students, zero billing orders.
- **Prepared, not executed:** `scripts/paystack-qa-identity-provision.mjs` and `.github/workflows/paystack-qa-identities-bootstrap.yml`. The script uses the previously installed protected QA owner secret and two NEW protected passwords, verifies the exact owner connection/host and synthetic school, writes two scrypt-hashed QA credentials, requires MFA for the admin, and assigns the teacher to Basic 5 Computing.
- The workflow's default job condition is **false**. To run ONLY after reviewing the code, add these two GitHub **environment secrets** to **`paystack-qa-bootstrap`**: `PAYSTACK_QA_ADMIN_PASSWORD` and `PAYSTACK_QA_TEACHER_PASSWORD`. They must be different, strong, unique QA-only passwords (at least 16 characters). Do not paste them in chat or source control.
- For the authenticated teacher staging tests also configure `TEACHER_STAGING_QA_TEACHER_EMAIL=qa.teacher@example.test` and `TEACHER_STAGING_QA_TEACHER_PASSWORD` (the same teacher test password) as **environment secrets** under `teacher-library-staging`. Email is not sensitive but this existing preflight checks for it as a secret.
- Explicit one-time opt-in is `PAYSTACK_QA_IDENTITIES_PR_ENABLED=true` as a **repository variable**. After the reviewed workflow completes successfully, return it to **false**. Production permissions, Paystack and licence entitlements remain unchanged.
- **Not yet passed:** complete initial admin MFA enrollment and authenticated teacher/admin staging API checks; E2E school self-service applicant email verification and initial password setup.

## 2. Six-stage Paystack purchase-to-activation workflow
- Designed: plan, academic period, hosted Paystack, independent server verification, Super Admin MFA approval, secure authorization code, school code redemption.
- Previously passed: provider-backed test-merchant API verification with an isolated test payment; this is **not** the full workflow.
- Added unit tests: modern timestamped `Paystack-Signature` HMAC, replay window, tampered body, legacy header fallback, new-header precedence, and server verification of GHS currency, amount and order reference.
- **Not yet passed:** webhook delivery from Paystack test merchant to the dedicated QA Worker, authorized code issuance, MFA administrator approval and redemption E2E. The QA Worker still has `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`. It must remain so until the identities, test `whsec_` secret, and signed webhook acceptance are ready.
- Test/webhook secrets must be set **only** in protected Cloudflare/GitHub QA environments, never Pages client JavaScript. Do not set a live merchant key in the synthetic Worker.

## 3. Optional add-ons and commercial administration
- Isolated QA master migration `0025i_platform_billing_addons.sql` applied with two **disabled** suggested prices: 5 GB storage GH₵40; 100 SMS credits GH₵30. The prices are editable by a Platform Super Admin but the database and API refuse sale enablement until `fulfilment_ready=true`, which is deliberately **false** for both. User interface displays them as **Not for sale yet**.
- The core plan/term/year price manager and purchase list remain in place.
- **Not yet implemented:** actual add-on checkout, storage quota accounting/enforcement, a Ghana messaging supplier, SMS credit balance/debit ledger, downloadable compliant receipts/tax invoices, automated renewal notices, refunds, disputes and customer messaging. Do not advertise add-ons as purchasable.

## 4. Upgrade Plan interface
- Corrected status lookup to use the real `licence.license` response, displays Ghana-local formatted expiry and days remaining, and removes overlapping sticky behavior **only** on Upgrade Plan while preserving the common sticky headers elsewhere.
- Source changes are staged in `frontend/parity-enterprise-workspaces.js` and `frontend/edusentia-billing.css`. Browser visual QA on desktop and mobile remains required.

## 5. Financial reconciliation and production safety
- Added `worker/src/billing-reconciliation.ts` and a protected Super Admin **read-only internal ledger consistency** panel. It flags activation/order mismatches, refunded/disputed charges with redeemed licenses, missing verification data, suspicious/stale orders, and expected GHS currency.
- Recorded verified amounts are **not** bank settlement. Real provider payout reconciliation, partial refunds/chargebacks, downloadable receipts and ledger exports are still outstanding.
- Unit tests and GitHub Actions are required; status must be verified against current PR head before release.
- Existing schools stay grandfathered. The new `requires_paid_activation` flag is disabled for legacy tenants and true only for newly approved schools.
- The new `SCHOOL_ACCESS_GATE_ENABLED` is **false in production and staging**, and production Paystack collection remains off.
- No merge, production migration, merchant live key, checkout switch or actual school activation is authorized by this tracker.

## Review and acceptance checklist
1. Deploy reviewed QA identities using protected, unique secrets. Complete School System Admin MFA, account login, teacher class/subject, tenant isolation and expired/no-plan access checks.
2. Configure test `sk_test_` and `whsec_` secrets in the isolated QA Worker. Test webhook event delivery and callback; prove that server reference, amount and currency match, duplicate callbacks do not grant access, and fake/expired headers fail.
3. Use controlled sandbox approval and redemption to prove that payment does not unlock a plan before MFA-backed authorization and single-use code redemption.
4. Complete add-on provider fulfilment and ledger, automated delivery, compliant receipt/refund/renewal features; simulate reversals and disputes.
5. Verify calendar dates, security/permission cases, live browser experience on mobile and desktop, production backups, and a separate explicit deployment approval.

Review: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/115

## 6. Verified applicant login foundation (QA-only, 2026-12-04)

- Committed opt-in applicant identity routes, restricted applicant cookie/session, secure one-time email verification and password creation, preapproval status interface, verification resend, and one-time hash transfer to the approved tenant administrator. **Unset `SCHOOL_APPLICANT_LOGIN_ENABLED` defaults to disabled; production stays unchanged.**
- Added `database/migrations/0025j_registration_applicant_identity.sql`. Disposable PostgreSQL 17 acceptance workflow **PASSED** on PR #115. Applied this additive migration to **isolated Neon synthetic QA master only**, then read back one migration marker, empty applicant table, zero billing orders, zero authenticated users, exactly one synthetic tenant registry.
- Verified Worker Quality Gate and staging readiness passed on the implementation branch. A typecheck, SQL smoke or isolated migration is **not proof of email delivery or new-registrant login E2E**.
- **Blocked** until protected synthetic QA credentials are supplied: two distinct `PAYSTACK_QA_ADMIN_PASSWORD` and `PAYSTACK_QA_TEACHER_PASSWORD` secrets under GitHub environment `paystack-qa-bootstrap`. Then explicitly toggle `PAYSTACK_QA_IDENTITIES_PR_ENABLED=true` for the one-time workflow, inspect authenticated QA and MFA, and set it back to `false`.
- For staging teacher tests, set `TEACHER_STAGING_QA_TEACHER_EMAIL=qa.teacher@example.test`, corresponding `TEACHER_STAGING_QA_TEACHER_PASSWORD`, and unique 32+-character `TEACHER_STAGING_SESSION_PEPPER` in environment `teacher-library-staging`. Do not paste values in chat, issues, Pages JavaScript or commits.
- **Blocked** pending verified Resend sender and Worker secret configuration: `RESEND_API_KEY`, `EMAIL_FROM`, and correctly configured SPF/DKIM/bounce handling for test mail. Do not enable applicant routes, send real registration mail, or merge until all required staging proof passes.
- Still required: registration email delivery, expired/replayed link and duplicate signup tests; applicant login and lockout; one-time tenant credential handoff with mandatory MFA; denied/suspended application paths; password reset and recovery; role separation; and paid licence activation acceptance.
- Feature flag `SCHOOL_ACCESS_GATE_ENABLED` remains `false` on production and staging; do not enable the applicant feature commercially while the protected paid-access policy is disabled.
