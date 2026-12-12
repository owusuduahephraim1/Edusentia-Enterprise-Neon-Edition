# Frihands production pilot: physical provisioning versus paid licence activation

**Verified:** 2026-12-12, production Neon master (read-only queries).
**Scope:** Frihands Educational Complex, public code `FEC26`, canonical tenant `FEC-000004`, isolated database `edusentia_fec_000004`.

## Accepted evidence

- Owner-submitted Platform Super Administrator screenshots show the approved registration, isolated-ready school, Starter plan, and Nipe International School still in the same administration console.
- Independent production master confirms exactly one Frihands school, successful first-attempt ready provisioning job, `isolated_ready`, and already-transferred applicant password hash. A verified MFA factor exists for the registered school administrator in the isolated database; an actual completed school-admin MFA login still requires owner testing.
- Production master contains **zero Frihands billing orders and zero qualifying paid activations**. The controlled pilot intentionally left checkout disabled.
- The legacy `platform.mark_isolated_tenant_ready` function set both master `platform.tenant_control.license_status` and `app.tenant_licenses.status` to `active` on physical readiness, even where `requires_paid_activation=true`. These states were misleading and must not serve as payment evidence.
- Nipe's legacy `requires_paid_activation=false` licence remains active and independent. Nipe's 58 student records must be preserved.

## Corrective patch

The additive migration `database/migrations/0025p_paid_license_provisioning_invariant.sql` changes the physical-readiness function to preserve `pending_activation` until the exact existing server-side paid-order evidence is present. It reconciles any similarly inconsistent paid-gated master/tenant licence records. Legacy, non-paid-gated licences such as Nipe are unaffected. No new school database, payment, Paystack transaction, applicant email or login token is created by the migration.

The administration Tenants table now distinguishes **Isolated Ready** from **Awaiting paid activation**.

## Protected production maintenance: universal policy

The original **Frihands-only** GitHub repair action #1 failed because
`EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL` was missing from the protected
`paystack-live-verification` environment. No SQL mutation occurred.

That workflow has been removed. Its replacement is **system-wide** and covers
all current and future tenants, not just Frihands. Follow
[Global paid-licence production invariant](GLOBAL_PAID_LICENSE_PRODUCTION_INVARIANT_20261212.md)
for the new owner-protected manual readiness check, exact secret setup,
universal migration installation, verified Nipe/payer preservation, and
re-run-safe state readback.

**Upcoming licence coverage:** Frihands' configured Starter coverage ends 2026-12-17 23:59:59 UTC. The administrator must review appropriate commercial coverage dates before any paid upgrade. This migration changes neither dates nor plan pricing.

This patch does **not** enable checkout, change Paystack live configuration, authorize a real debit, provision another school, or certify general public production onboarding.
