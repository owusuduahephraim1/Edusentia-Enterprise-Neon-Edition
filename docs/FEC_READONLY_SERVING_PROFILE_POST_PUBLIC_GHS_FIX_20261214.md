# Fix: legacy FEC payment-off audit rejected the authorized public GHS live Worker

## Root cause

After Edusentia's owner-protected public GHS release, the **same 100% serving Worker** can correctly have `BILLING_CHECKOUT_ENABLED=true`, `PAYSTACK_MODE=live` and `PAYSTACK_LIVE_APPROVED=true`. The original `Frihands GH2 serving Worker baseline (READ ONLY, NO CHARGE)` was written **before that public release**, when all checkout flags were required to be disabled. The screenshot of workflow run #3 shows `FEC_SERVING_READONLY_UNEXPECTED_LIVE_BINDING_BILLING_CHECKOUT_ENABLED` because the historical policy was applied to a newer production phase.

**Do not change the actual Cloudflare bindings back to false.** That would disrupt the existing customer payment workflow.

## Implementation

The read-only owner-scoped auditor now accepts **exactly two mutually exclusive profiles**:

| Profile | Checkout | Mode | Payment approval | Signing | Additional requirements |
|---|---|---|---|---|---|
| `payment-disabled` | `false` | `disabled` | `false` | `disabled` | Commercial override flags absent |
| `public-live` | `true` | `live` | `true` | `modern` | `public-ghs-v1`, accepted public pilot, *exact owner-pinned* six-price SHA-256, diagnostic flag `false`, no diagnostic expiry |

Both profiles require strict school applicant login and school access gates, disabled one-school pilot override, tenant R2 identity and protected secret descriptors. Unexpected bindings, missing secrets, split traffic, mismatched deployment IDs, or mixed checkout modes fail closed.

The audit now makes **two** Cloudflare GET requests for deployment metadata (before and after inspecting the version, binding descriptors, and webhook GET 405) so a concurrent deployment change cannot yield a false match.

The output distinguishes the observed profile. It explicitly says the audit **does not certify** source-bundle parity, provider-origin signed webhook delivery, current license/billing database consistency, rollout authorization, or rollback execution. It never calls Paystack, writes Neon/R2, initiates a charge, changes Cloudflare traffic, or alters GitHub secrets.

The same owner-protected `workflow_dispatch` input `ATTEST_FEC_GH2_SERVING_ROLLBACK_READONLY` remains supported. Although historical in name, it now audits the observed current live/off profile rather than making the false claim that payments are disabled.

## Verification and deployment

- Run `node --test tests/frihands-gh2-live-serving-baseline.test.mjs` with synthetic Cloudflare responses.
- Expect the exact approved live fixture and original disabled fixture to pass.
- Expect altered hashes, weakened signing, live/test flag mixtures, unexpected tenant overrides, missing R2/secrets, and moved deployments to be rejected.
- This **source-only PR** must pass all synthetic/Worker checks before merging the updated read-only workflow.
- After merging to main, the owner may rerun the workflow on `main`; approve `paystack-live-verification` if prompted. Previous run #3 remains a historical failure. A new run is required.
- If the live Worker no longer matches the owner-pinned GHS binding profile, the protected audit must continue to fail with its exact field error; investigate before any release. Do not reinterpret a failed live-profile check as permission to adjust live merchant flags.

Report-card PR #301 and commercial source-attestation PR #302 remain independent drafts. No student records, published report PDFs, existing Nipe School Settings template, merchant data, school plans, email behavior, or production Worker are changed by this source-only repair.
