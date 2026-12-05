# Edusentia self-service school onboarding and licence access plan

## Current production schema status, December 5, 2026

The approved database-only maintenance installed `0025h_registration_contact_email` and `0025j_registration_applicant_identity` in the production **master** database. Existing schools retain their active licences and `requires_paid_activation=false`; the applicant and school-access Worker features remain disabled pending a separate code release and tested email provider. Do not interpret historical notes saying these schema migrations are QA-only as current status. New school approval is held until the application release has been independently verified. No live payments are enabled.


**Stage:** security-gated implementation foundation in PR #115. **Do not merge or enable** the new school-access gate in production until all tests and required services are complete.

## Agreed policy

1. An applicant registers a school using an email address they control. The address must be verified by an expiring, single-use token delivered to that inbox before password creation. Never return setup tokens to a public registration response or permit password claims solely on registration ID.
2. The applicant chooses a strong password. The applicant is authenticated in a dedicated **registration/applicant** scope before school provisioning. This is not a tenant session and grants **zero school data or administrative API rights**.
3. Pending applicants may see a tailored restricted landing screen, registration status, plan comparisons, support instructions and logout. They must never be authenticated as active school System Administrators until the platform authorizes and provisions the school.
4. Super Admin approval remains mandatory. After approved provisioning, the applicant's **verified contact email** becomes the school administrator login. A secure self-service setup and claim process must be connected automatically rather than relying on a manually disclosed code or password. MFA is mandatory for a System Administrator.
5. New schools require an authorized, verified, *paid* licence redemption for full operations. The migration adds `platform.tenant_control.requires_paid_activation`, default `false` for legacy schools, `true` for **new approvals only**. New schools do not bypass the gate through the initial Starter entitlement.
6. When operational access expires, teachers, principals, accountants, students and other members retain their account identities but cannot access school business APIs. Administrators alone may compare/purchase a plan and redeem the approved code. Logout remains available. Restricted navigation is faded, disabled and clearly labelled; never rely on CSS for security.
7. Server-side enforcement checks the current school control state, exact academic coverage dates and the **redeemed paid authorization tied to the current plan/period**. The restricted route allowlist covers catalogue, verification and activation for MFA-verified administrators; ordinary school RPCs, uploads, downloads and signed backup/restore transfers must be denied.
8. School suspension, cancellation and denial remain distinct from subscription expiry. A suspended or denied school cannot use checkout to bypass platform review.

## Safe default commercial ordering

**Preferred:** Email verification → applicant password/MFA → application review → Super Admin approval → tenant provisioning → plan selection/payment → provider reconciliation → authorized one-time code → school redemption → operational access.

This deliberately differs from collecting payment while registration is pending. Charging a school before it is accepted could create refund obligations if the Super Admin rejects registration. A pre-approval payment option would need a separate `registration_id` billing ledger, refund policy and payment attribution that does **not** depend on a provisioned tenant. It must never unlock modules without approval. Do not enable such collections until separately implemented and approved.

## Implemented in the development branch

- Reusable server policy in `worker/src/school-access.ts`, with denial by default for missing, suspended, expired, unactivated and unapproved tenants.
- Full access for approved, in-term schools; legacy entitlements preserved while new school access additionally demands a redeemed paid order matching the current licence authorization and calendar period.
- Server authorization checks in `worker/src/routes.ts` plus signed backup/restore transfers. Existing full-access routes are unchanged when the switch is disabled.
- Session access mode supplied to the frontend only under an explicit opt-in.
- Restricted school workspace and faded navigation in `frontend/app.js` and `frontend/edusentia-billing.css`; only Upgrade Plan and protected activation are available to an authenticated School System Administrator. Other school roles see the notice and logout.
- Prepared master migration `0025h_registration_contact_email.sql`: new approvals use the contact email, and new schools require paid activation. It was applied and read back **only in the synthetic QA master**. Production migration has NOT been applied.
- Tests cover paid-only access, expiry, missing/suspended schools, role restrictions, transfer signing scope and backwards compatibility.
- The feature flag `SCHOOL_ACCESS_GATE_ENABLED=false` is set in **both** Worker production and staging configurations. These new restrictions are **not currently active on live schools**.

## Applicant email authentication: development-branch implementation, not enabled

A separate **opt-in** implementation is now staged in PR #115, entirely disabled by default:
- Master-only schema `0025j_registration_applicant_identity.sql` stores the registration-scoped account, hashed single-use 30-minute email token, scrypt password digest, rate-limited 8-hour applicant session and transfer checkpoint. It is **not** installed on production.
- `worker/src/applicant-onboarding.ts` provides verified school registration, generic rate-limited verification resends, token inspection, single-use email/password completion, account login, application status and logout. Tokens never appear in registration responses or logs. Applicants have no tenant or platform administrator privileges.
- `worker/src/platform-routes.ts` checks verified ownership and password presence before Super Admin approval, **only when** `SCHOOL_APPLICANT_LOGIN_ENABLED=true`.
- `worker/src/provisioning.ts` transfers the verified scrypt password hash to the created school administrator once after tenant initialization. First tenant sign-in still requires MFA, and the operation does not grant any licence.
- `frontend/applicant-setup.html`, `frontend/applicant-status.html` and `frontend/applicant-onboarding.js` provide dedicated accessible enrollment/status screens, including password confirmation and verification resend.
- Existing registration and administrator handoff remain unchanged with the switch **unset/false**. All new routes return a disabled response until enabled.
- Requires real verified Resend sender configuration (`RESEND_API_KEY`, `EMAIL_FROM`), Turnstile, clean QA data and opt-in staging release. **Do not switch this on in production until the paid licence server gate is also approved and tested.** No email was sent in this preparation step.

## Outstanding before the applicant flow can be enabled for operational use

- Complete authenticated QA acceptance for the new registration-scoped account, including repeat signup, email link expiry, locked login, multi-school email and failed sender delivery. Password reset and multi-device session renewal remain unimplemented.
- Configure and verify the transactional email provider, SPF/DKIM and bounce monitoring. The Resend API integration is coded but has not been exercised against a real verified sender.
- Complete synthetic end-to-end verification of the one-time password-hash transfer and tenant MFA after actual isolated provisioning.
- Run browser/mobile accessibility and session-isolation tests for the new applicant setup and status screens. Pending schools still cannot log in through the current tenant login.
- A reviewed transition path for suspended tenants to enter **restricted** sessions without regaining business API privileges. The current routing rejects suspended schools entirely.
- Synthetic end-to-end tests for verified signup, duplicate email across schools, refused registration, MFA, password reset, pending status, rejected payment, double webhook, refund and move from restricted to full after code redemption; none should be inferred from a passing typecheck or SQL fixture.
- Paystack signed webhook test and actual in-application subscription lifecycle tests in isolated staging.
- Final policy on advance payment for pending registrations; refunds, disputes, retention, receipts, messaging and grace periods.

## Critical test cases before enabling the gate

| Case | Expected |
|---|---|
| Applicant registers someone else's email | No password claim until inbox ownership verified |
| Pending school | Status/plan preview and logout only, no school data or modules |
| Approved school without payment | Restricted Upgrade Plan + logout |
| Pending or failed provider transaction | No code, no school access |
| Paid and approved with unredeemed code | No school access |
| Approved + valid redeemed licence | Normal role-based workspace |
| Licence expiry at boundary instant | All roles' operational API access revoked |
| School suspended despite payment | Still restricted |
| Cross-school login email reused | Must choose or prove school; no cross-tenant access |
| Existing licensed production school | Unaffected unless explicitly migrated and authorized |
| Expired signed download/upload URL | Denied by server even if issued earlier |

Security references: OWASP email verification (https://cheatsheetseries.owasp.org/cheatsheets/Email_Validation_and_Verification_Cheat_Sheet.html) and authorization (https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
