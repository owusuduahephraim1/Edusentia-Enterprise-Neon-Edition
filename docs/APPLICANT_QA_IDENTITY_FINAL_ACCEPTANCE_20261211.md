# Applicant self-service: controlled staging identity acceptance

**Acceptance date:** 2026-12-11 UTC.  
**Decision:** PASS for the **isolated synthetic-QA verified applicant identity flow only**.  
**Production public registration, tenant provisioning, school MFA and live commercial checkout:** NOT AUTHORIZED by this acceptance.

## Final observed evidence

| Check | Actual evidence | Result |
|---|---|---|
| Real Resend applicant verification send and QA account creation | [Applicant Self-Service Protected Real Staging Email Acceptance #21](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48896263407) | PASS |
| Corrected applicant login and session query on older synthetic QA schema | [PR #246](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/246), merged commit `97e78d46e2022dcb8710c0a73b504c1ae6bdf062` | PASS, CI |
| Protected staging-only Worker deploy and post-deploy health/identity attestation | [Applicant Self-Service Protected Staging Login Fix #2](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48900106879) | PASS |
| Verified owner-used password, pending application displayed in staging portal | Owner screenshot dated December 11, 2026 | PASS, browser |
| Verified account session, used one-time token, no tenant, no production effect | [Applicant Self-Service QA Redemption Read-only Confirmation #8](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48900638116) | PASS |

**Read-only final audit:** `{"status":"VERIFIED_SIGNED_IN","accepted":true,"passwordCreated":true,"applicantLoginVerified":true,"noTenantProvisioned":true,"productionUnmodified":true}`.

The audit's identity source is the isolated synthetic QA project `damp-bird-25634962`, branch `br-cool-sun-be6i7z3v`, database `edusentia`; no production identity data, password, token, or connection secret is reproduced in this record. The pending synthetic application is `QA Applicant Verified Email Pilot`. No tenant or licence was provisioned during the audit.

## Remaining applicant acceptance and operational sequencing

1. **QA-only school approval and denial:** exercise Super Administrator AAL2 review of synthetic pending requests, verify denied/cancelled route access, and preserve safe pending applicant behavior.
2. **Separate synthetic Basic/JHS and SHS provisioning:** prove tenant/database isolation, one-time credential handoff, mandatory school System Administrator MFA, and no academic module access until verified paid activation. Do not approve the existing synthetic email pilot automatically if doing so would destroy the verified pending-state evidence; use separate synthetic requests and protected QA review.
3. **Identity negative paths:** prove token expiry/replay denial, resend cooldown, failed login/lockout, sign-out, session expiry and recovery. Preserve real mailbox rate limits and do not create unsanctioned emails.
4. **Commercial acceptance remains separate:** approved GHS term/year price card, signed Paystack TEST webhook/reconciliation, idempotency, bounded activation and renewal, privacy/legal/finance/operational sign-off.
5. **Production release:** separate exact-commit owner-protected approval with QA/prod identity, Nipe no-regression, existing backup and rollback gates, and paid-access policy checks. Do not use this documentation update to flip any production flags, start real billing, or provision a real school.

Independent complete disaster recovery enhancement remains owner-deferred. Existing operational backup, data-protection, privacy and security requirements remain in force.

**Evidence scope note:** A green provider send is not proof of a human session, and a green session is not proof of school activation. This acceptance includes both real provider dispatch and actual owner-used login, independently confirmed by read-only SQL, but does not cover the remaining provisioning and commercial lifecycle.
