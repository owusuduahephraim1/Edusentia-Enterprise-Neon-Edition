# Current serving payment Worker: read-only source inventory and rollback availability

**Scope:** owner-protected Cloudflare GET only. **Not a payment, deploy, rollback test, source approval, pricing change, or tenant modification.**

## Why

On 14 December 2026 the existing protected metadata workflow **Edusentia serving Worker payment profile #9** succeeded for the actual 100% serving Cloudflare version `ac9058cf-62d0-4569-b3f0-d5bb2fbbacc5`. It observed `public-live` with the pinned six-price digest, applicant access, protected secret descriptors, and R2. This does not establish that current source bytes match a separately approved application build, that an emergency rollback has actually executed, or that a new Paystack webhook has been delivered to this version.

Historical evidence already exists for 12 December: public billing release #10 attested the reconstructed original applicant bundle, genuine Paystack `charge.success` HTTP 2xx delivery for FEC26, the prior GHS version `b0182f8a-991f-440c-951c-79b1811ab51d`, and the payment-off fallback `80d5bb58-0f65-4818-8832-0a0c962b24ca`. These historical facts must not be mislabeled as a test on the newer serving version.

## New diagnostic contract

1. Synthetic PR checks contain no provider credentials or network calls.
2. An owner-only `main` dispatch under the existing `paystack-live-verification` protected environment takes the exact expected current version ID. It fetches deployments before/after the audit, refuses split traffic or intervening deployments, and checks actual 100% serving version metadata.
3. Checks current `public-live` binding profile, applicant access, price digest, protected secret names and production R2 bucket against the existing strict audit.
4. Reads the current version's Cloudflare JavaScript module bytes into job memory via `?include=modules`, reports only a deterministic SHA-256 fingerprint, and **does not** print source or claim its source provenance. The fingerprint needs independent comparison with a protected, reconstructed, owner-approved build to certify parity.
5. Reads the historical payment-off and prior public-live version descriptors and validates their expected payment, secret and pricing profiles. Version availability does not establish an executable or successful rollback.
6. Uses Cloudflare GET only. No Paystack API, webhook POST, Neon SQL, bank account, R2 mutation, traffic shift, secret change, or licence is accessed or changed.

## To run after reviewed merge (do not merge merely to pass a payment gate)

Open **GitHub Actions → Payment serving-source and rollback inventory (READ ONLY, NO CHARGE) → Run workflow**, choose `main`, action `ATTEST_PAYMENT_SERVING_PROVENANCE_READONLY`, and the independently read-back serving version. Approve the existing protected environment only through the normal GitHub review. A newer serving version requires a new independently observed version input. Never force the old value. Do not remove the existing release gates or disable self-review protection.

### What a passing diagnostic does NOT certify

A passing diagnostic means **current metadata + observed module fingerprint + historical rollback descriptor availability**. To reach complete source parity, independently reconstruct the approved exact Worker candidate and compare its module hashes against the observed fingerprint under owner-protected review. Verify signed live webhook delivery for the **currently serving version** from genuine provider event logs, and verify rollback readiness through a separately approved controlled test. Never make another real payment merely to verify the integration.

**No production rollout or payment action is requested by this PR.**

Developed by Nana K IT Solutions Consult.
