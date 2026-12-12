# System-wide paid-licence invariant: every present and future school

## Verified failure and boundaries (2026-12-12)

[Old protected Frihands workflow #1](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/49008028358) stopped before opening any Neon connection. The protected GitHub Actions log displayed `OWNER_DATABASE_URL: ` empty, and `Configure the protected production owner URL before running`. The migration was **not applied**.

The defect is systemic, not Frihands-specific: the legacy `platform.mark_isolated_tenant_ready` marks both licence records `active` when physical provisioning finishes, regardless of paid activation. Frihands was the first real owner-accepted example. Production master showed **zero Frihands payment orders**, and Nipe must remain unchanged.

## Permanent rule

Every approved new school, regardless of type, public code, plan or billing period:

1. Keeps its original verified applicant identity; it may create its isolated Neon database, transfer its existing credential hash once, require MFA, and reach `database_state=isolated_ready`.
2. If `requires_paid_activation=true`, its master licence and tenant-control status must remain `pending_activation` unless there is a **matching active billing order and used authorization for that tenant, exact plan, academic period and licence start/end dates**.
3. No UI label, old admin setting, provisioner retry or unverified payment alone is entitlement. The server-side `schoolAccessForTenantId` must continue requiring matching paid evidence before giving full academic, staff, finance, storage, or download access.
4. Existing genuinely paid tenants must remain active. Existing grandfathered tenants with `requires_paid_activation=false` (Nipe included) retain their active licences.
5. `platform.mark_isolated_tenant_ready` is amended by additive master migration `0025p_paid_license_provisioning_invariant`. The same migration reconciles **all** already-provisioned paid-gated tenants marked active without qualifying payment. It does not target a particular tenant code, count or database name.

## Generic protected production maintenance workflow

`.github/workflows/global-paid-license-invariant.yml`, named **Production global paid-license invariant (owner-protected)**, replaces the old single-Frihands action. Owner-only, manual, on `main`, with a protected `paystack-live-verification` environment.

**One-time secret required:** in [GitHub environments](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/settings/environments) open `paystack-live-verification` > **Environment secrets** > **Add environment secret**.

- Name: `EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL`
- Value: a complete **private direct, non-pooled, TLS** PostgreSQL connection string from [production Neon project calm-grass-25059501](https://console.neon.tech/app/projects/calm-grass-25059501), branch `br-billowing-sun-b5jctvmk`, database `edusentia`, role `edusentia_owner`. Direct host: `ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech`.
- **Never paste the secret into ChatGPT, issues, PRs, screenshots, documentation, environment variables, workflow inputs, or GitHub plaintext variables.** Only GitHub *encrypted environment secret*.

The workflow refuses missing, pooled, wrong-host, wrong-role, wrong-database or wrong-branch connections before any write. Its SQL runner does not place the password on the command line and prints only safe result codes. All owner, repository, `main`, protected environment, action and confirmation checks are mandatory.

### Run sequence

1. Open [global paid-license invariant](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/workflows/global-paid-license-invariant.yml) on `main`.
2. Choose `CHECK_GLOBAL_PAID_LICENSE_READINESS`. This runs a **read-only** all-tenant audit; expected `GLOBAL_PAID_INSTALL_REQUIRED` if not yet installed. It counts current unpaid-active anomalies without displaying applicant or school data.
3. Choose `APPLY_GLOBAL_PAID_LICENSE_INVARIANT` and enter exactly `I_APPROVE_PRODUCTION_GLOBAL_PAID_LICENSE_REPAIR`. Approve the protected `paystack-live-verification` deployment when GitHub requests it.
4. Expect `GLOBAL_PAID_INVARIANT_READY`. The workflow reads back the migration marker, function body, zero unverified active paid licences, zero mismatched active master/tenant licences, unchanged current tenant/registration/provisioning counts, unchanged legitimate paid and legacy tenant fingerprints (including Nipe), and unchanged payment table counts.
5. A repeat `APPLY` with the already verified invariant is a **read-only no-op** (`GLOBAL_PAID_ALREADY_READY`). No repeated payment, email or provisioning is triggered.
6. Validate the serving production access gate remains on and checkout off, then deploy the separately reviewed Platform Admin Pages change showing **Awaiting paid activation**. Do **not** mistake `isolated_ready` for payment.

This does **not** approve any of the six public subscription prices or enable real checkout, nor does it prove an actual Paystack-origin signed webhook. Those remain independent commercial release gates.

## Additional acceptance

Test a second synthetic future school in QA against the installed function after this release. Verify the same `pending_activation` state for Basic/JHS and SHS, correct subsequent payment-linked activation, re-entrant provisioner behavior, MFA, denied school data access and Nipe isolation. Never do these synthetic tests on live Nipe/Frihands production records.
