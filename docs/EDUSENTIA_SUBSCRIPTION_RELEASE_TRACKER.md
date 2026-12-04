# Edusentia commercial subscription release tracker
Updated 2026-12-04. This is an **incomplete protected development branch**, not permission to collect real funds.

## 1. Synthetic school: School Administrator first, Teacher created by the school

- **Successfully provisioned in isolated QA on December 4, 2026:** dedicated synthetic school `QA_EDUSENTIA_BILLING`, one `qa.admin@example.test` School System Administrator with scrypt credential, mandatory MFA configuration and single active master login route. Read-back confirmed one admin membership/profile, Basic 5 and Computing reference rows, no Teacher accounts or assignments, zero students, zero billing orders and a `pending_activation` licence. Successful protected GitHub Actions run: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47422012183 .
- **One-time bootstrap only creates a School System Administrator**, `qa.admin@example.test`, with a strong scrypt password, active school login route and **mandatory MFA**. It seeds fictional Basic 5 and Computing reference data but **never creates Teacher accounts, Teacher passwords, class-subject teaching links or teacher login routes**.
- The protected admin-only workflow `.github/workflows/paystack-qa-identities-bootstrap.yml` has completed successfully. `PAYSTACK_QA_OWNER_DATABASE_URL` and `PAYSTACK_QA_ADMIN_PASSWORD` stay in protected `paystack-qa-bootstrap` GitHub secrets. The owner **must now reset repository variable `PAYSTACK_QA_IDENTITIES_PR_ENABLED=false`** to prevent additional opt-in attempts. No Teacher bootstrap secret is used.
- Once reviewed, use repository variable `PAYSTACK_QA_IDENTITIES_PR_ENABLED=true` for the **one-time** protected bootstrap; set it back to **false** after success. Never paste the password or connection string into GitHub issues, public logs, files, or chat.
- The signed-in School System Administrator completes TOTP MFA, verifies the school subscription is **not yet operational**, and participates in sandbox licence activation. After a valid authorized paid licence has been redeemed, the Administrator uses **School User Management** to create a fictional Class Teacher or Subject Teacher account with a temporary password, mandatory password-change policy, and appropriate Basic 5/Computing role permissions. This calls the normal MFA-restricted, licence-aware `POST /api/compat/functions/admin-user-management` action `create`.
- Teacher credentials must originate from that authorized School Administrator action. Do **not** insert `authn.users`, `authn.password_credentials`, `public.profiles`, `public.teachers` or teacher login routes directly in the QA bootstrap.
- Only **after** the Teacher exists through the product workflow, put the actual QA Teacher email and temporary password in the protected `teacher-library-staging` environment: `TEACHER_STAGING_QA_TEACHER_EMAIL`, `TEACHER_STAGING_QA_TEACHER_PASSWORD`. Use the separate `TEACHER_STAGING_SESSION_PEPPER` and existing staging Neon scope. The Teacher's first login may enforce password replacement before normal module tests. Keep all secrets out of source control.
- **Remaining QA gates:** actual Administrator TOTP enrollment/login, activation-restricted API checks, signed test webhook and independent payment reconciliation, Super Admin MFA approval and licence-code redemption, then School Administrator-created Teacher, two-role authenticated staging tests, cross-role restrictions and expired-licence denial. No login/MFA/payment end-to-end verification is claimed.

## QA Stage 1 continuation: isolated login and licence-gate checks

- The repository owner confirmed `PAYSTACK_QA_IDENTITIES_PR_ENABLED=false` following successful admin-only provisioning. This variable is not readable through the current GitHub connection, so the owner's confirmation is the status source. **Do not turn it back on** for ordinary tests.
- Read-only Neon inspection confirmed `QA_EDUSENTIA_BILLING` is `active` and `isolated_ready` with `pending_activation` licence, a single MFA-required School Administrator and no Teacher accounts. There are zero TOTP factors, login challenges or authenticated sessions. **Actual Administrator sign-in, MFA enrollment and MFA completion remain untested.**
- In the PR **only**, `worker/wrangler.jsonc` sets `SCHOOL_ACCESS_GATE_ENABLED=true` for **staging**, leaving the default production value `false`. Staging Paystack flags remain `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_MODE=disabled` and `PAYSTACK_LIVE_APPROVED=false`. The staging API deployment workflow now rejects an accidental stage without the mandatory access gate.
- A regression test now verifies an unactivated synthetic School Administrator can access only permitted licence catalogue/status/activation routes, while authenticated Teacher and staff management, bootstrap, SBA and uploads remain blocked. **Corrected an ordering bug in `worker/src/routes.ts` that previously dispatched legacy `admin-user-management` before the subscription gate.** The guard now executes before legacy account operations, with a tightly scoped exception only for a user whose temporary password must be changed. Public sign-in, MFA and logout remain outside the authenticated business API gate.
- **No staging Worker was deployed by these changes.** The opt-in `PAYSTACK_STAGING_API_PR_ENABLED` must remain disabled until the protected QA staging connection/session secrets are verified, and first-login MFA testing is planned. No production merge or real payment is authorized.

### Read-only QA stage preflight and MFA acceptance preparation (December 4, 2026)

- Read-only GitHub staging readiness now **passed**, including independently checked Neon roles, inherited-data quarantine, the one synthetic MFA Administrator, pending-paid-licence and the presence of the existing Cloudflare staging Pages, Worker and R2 resources. The protected session pepper is already configured. **Teacher login secrets are correctly deferred** because the School Administrator owns their creation.
- The isolated staging Worker bootstrap was deliberately **skipped**; its one-time `PAYSTACK_STAGING_API_PR_ENABLED` repository opt-in has not been enabled. Its workflow now requires `SCHOOL_ACCESS_GATE_ENABLED=true` on staging, `false` on production, disabled payment flags, QA-only data, and the one synthetic Administrator.
- Added automated tests for strict QA role/tenant/license invariants and a protected, *disabled-by-default* Administrator MFA smoke. That smoke requires the owner to complete authenticator enrollment and save the QA TOTP seed in the protected GitHub environment. It checks AAL2, an unpaid licence's `school_access_restricted` responses and wrong-origin denial. It does not create any Teacher identity or payment.
- The precise safe sequence is in `docs/PAYSTACK_QA_ADMIN_MFA_STAGING_RUNBOOK.md`. **Still not completed:** deploy current stage-only gate, actual MFA enrollment/sign-in, the protected authenticated smoke, and full Paystack webhook/redemption E2E.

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
1. Bootstrap ONLY the MFA-required QA School Administrator with a protected password; test the approved licence restriction and activation before the School Administrator creates the fictional Teacher through Edusentia User Management. Then verify Teacher class/subject authorization, isolation and expired/no-plan access.
2. Configure test `sk_test_` and `whsec_` secrets in the isolated QA Worker. Test webhook event delivery and callback; prove that server reference, amount and currency match, duplicate callbacks do not grant access, and fake/expired headers fail.
3. Use controlled sandbox approval and redemption to prove that payment does not unlock a plan before MFA-backed authorization and single-use code redemption.
4. Complete add-on provider fulfilment and ledger, automated delivery, compliant receipt/refund/renewal features; simulate reversals and disputes.
5. Verify calendar dates, security/permission cases, live browser experience on mobile and desktop, production backups, and a separate explicit deployment approval.

Review: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/115

## 6. Verified applicant login foundation (QA-only, 2026-12-04)

- Committed opt-in applicant identity routes, restricted applicant cookie/session, secure one-time email verification and password creation, preapproval status interface, verification resend, and one-time hash transfer to the approved tenant administrator. **Unset `SCHOOL_APPLICANT_LOGIN_ENABLED` defaults to disabled; production stays unchanged.**
- Added `database/migrations/0025j_registration_applicant_identity.sql`. Disposable PostgreSQL 17 acceptance workflow **PASSED** on PR #115. Applied this additive migration to **isolated Neon synthetic QA master only**, then read back one migration marker, empty applicant table, zero billing orders, zero authenticated users, exactly one synthetic tenant registry.
- Verified Worker Quality Gate and staging readiness passed on the implementation branch. A typecheck, SQL smoke or isolated migration is **not proof of email delivery or new-registrant login E2E**.
- **Blocked** until protected synthetic QA School Administrator password is supplied: `PAYSTACK_QA_ADMIN_PASSWORD` in GitHub environment `paystack-qa-bootstrap`. Then opt in with `PAYSTACK_QA_IDENTITIES_PR_ENABLED=true` for the one-time admin-only workflow, complete the Administrator's MFA, and reset the variable to `false`. The QA Teacher is created later through the School Administrator's own user-management UI, not by initial provisioning.
- For staging Teacher tests, first create a QA Teacher from the authenticated MFA School Administrator's normal user-management interface after licence activation; then configure that actual generated Teacher email, actual password, and a unique 32+-character `TEACHER_STAGING_SESSION_PEPPER` in the protected `teacher-library-staging` environment. Do not pre-seed Teacher logins.
- **Blocked** pending verified Resend sender and Worker secret configuration: `RESEND_API_KEY`, `EMAIL_FROM`, and correctly configured SPF/DKIM/bounce handling for test mail. Do not enable applicant routes, send real registration mail, or merge until all required staging proof passes.
- Still required: registration email delivery, expired/replayed link and duplicate signup tests; applicant login and lockout; one-time tenant credential handoff with mandatory MFA; denied/suspended application paths; password reset and recovery; role separation; and paid licence activation acceptance.
- Feature flag `SCHOOL_ACCESS_GATE_ENABLED` remains `false` on production and staging; do not enable the applicant feature commercially while the protected paid-access policy is disabled.
