# Permanent public school billing: owner-protected release plan

Status: **code preparation only**, no public collection enabled. Frihands FEC26
completed one genuine GH₵2 payment, verified activation and protected checkout
closure on 12 December 2026. Do not mistake its pilot price for an approved
commercial price, and do not redeploy the latest unreviewed main Worker.

## Observed production baseline
- Master: Edusentia production Neon `br-billowing-sun-b5jctvmk`, database `edusentia`.
- FEC26: one GHS 200-pesewa order in `active`, matching `used` authorization,
  live Starter licence expiring 17 December 2026. The brief pilot coverage must
  be reviewed separately; issuing a new public licence does not extend it.
- Nipe: Professional legacy licence remains active, unrelated to FEC pilot.
- Worker: original `80d5bb58-0f65-4818-8832-0a0c962b24ca` restored 100%,
  with payment switched off after protected close run #6.
- Production prices currently include GH₵2 for every academic-term option,
  with GH₵5/10/20 for Starter/Professional/Enterprise academic years. These
  values are **not approved permanent prices merely because enabled=true**.

## Code control for future deployment
1. Permanent `public-ghs-v1` collection needs the existing independent
   `BILLING_CHECKOUT_ENABLED=true`, `PAYSTACK_MODE=live`, genuine Live key,
   `PAYSTACK_LIVE_APPROVED=true`, `PAYSTACK_COMMERCIAL_PILOT_ACCEPTED=true`,
   `PAYSTACK_LIVE_PILOT_SCOPE=disabled`, empty pilot expiry and a working
   explicit webhook verification mode.
2. **New** `PAYSTACK_COMMERCIAL_PRICE_SHA256` is the SHA-256 of a canonical
   JSON array of exactly six [plan code, period type, approved amount in
   pesewas] tuples. The Worker's actual master database schedule must match it
   before public checkout is advertised or any new public order is created.
   Disabled, absent, duplicate, malformed, foreign currency or changed prices
   block public checkout. Server checkout rejects unprovisioned school tenants.
3. The isolated FEC and Nipe one-school pilot logic remains intact. The
   canonical payment-off `worker/wrangler.jsonc` is deliberately unchanged.
4. Neither an email receipt nor the success redirect authorizes a licence:
   Paystack server verification, Platform Super Administrator re-verification,
   one-time code issuance, and school-code redemption remain separate.

## Owner pricing acceptance (read only)
1. Set the six **actual business-approved GHS tariffs** in the Platform Super
   Administrator Licensing page. The completed FEC test has not approved the
   GH₵2/GH₵5/GH₵10/GH₵20 test-tier schedule as general public pricing.
2. Dispatch `Public GHS commercial pricing owner attestation (READ ONLY)` on
   `main`. Enter the six approved amounts as **integer pesewas**, not Ghana
   cedis, and the exact confirmation
   `AUTHORIZE_PUBLIC_GHS_PRICE_ATTESTATION_ONLY`. GitHub may request
   `paystack-live-verification` environment approval.
3. The job compares all six prices with live master rows; checks the FEC paid
   order and used code, Nipe legacy licence, the global paid invariant, GET-only
   Paystack authentication, and original 100% payment-OFF Worker.
4. A successful run reports `PUBLIC_GHS_PRICE_READONLY_OWNER_ATTESTED` and
   the approved SHA-256 digest. It **does not** deploy or enable payments.

## Production GO/NO-GO that remains before unrestricted billing
- Verify actual Paystack-origin signed `charge.success` delivery and retries
  (not only locally generated HMAC probes). Use merchant dashboard event
  delivery evidence or a read-only provider event audit.
- Approve external settlement and receipt procedures, refund/dispute handling,
  renewal notices, and accurate academic-term/year coverage. Do not infer
  bank payout from an Edusentia billing ledger row.
- Build and validate a **new** frozen-applicant Worker candidate from the
  original attested 100% baseline. Overlay only reviewed billing source and
  preserve registration, protected admin MFA, R2, crons and all other tenants.
  Pin `PAYSTACK_COMMERCIAL_PRICE_SHA256` and approved Live secret bindings in
  a distinct zero-traffic version. Do not directly deploy current main Worker,
  which also contains independently gated unreleased changes.
- Review the inactive Cloudflare version's non-secret configuration, prove
  source bundle parity and test both promotion and emergency 100% rollback.
  Deploy only with another protected owner action after all GO gates pass.
- After deployment, test synthetic multi-tenant denial and one opted-in
  end-to-end customer journey. Do not make another real charge just to
  demonstrate readiness, and do not modify Nipe or Frihands billing records.

Until every GO condition passes, **keep public commercial charging OFF**.
