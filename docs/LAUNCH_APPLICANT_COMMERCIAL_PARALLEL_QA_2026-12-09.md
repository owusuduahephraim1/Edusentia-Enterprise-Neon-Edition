# Edusentia Enterprise: two-track protected QA (December 9, 2026)

**Active priorities:** A. Verified applicant email/onboarding; B. Paid commercial school onboarding. Independent complete disaster recovery is DEFERRED by the owner. Existing backups, privacy, security and any contractual data-protection requirements remain unchanged.

## One protected, no-charge read-only audit

Workflow: .github/workflows/launch-two-track-staging-audit.yml. From GitHub Actions on the reviewed main branch, choose Run workflow, action AUDIT_BOTH_READ_ONLY, and approve the existing teacher-library-staging environment if required. Both jobs are read-only; neither deploys a Worker or performs applicant registrations or money movement.

### Applicant email/identity job

- Reads only Cloudflare staging Worker deployment and serving version metadata, using GET. Rechecks that no deployment changed during the audit.
- Inspects only binding *names, types and safe public flag values*: RESEND_API_KEY, TURNSTILE_SECRET, DATABASE_URL, EMAIL_FROM, APP_ORIGIN and APPLICANT_SETUP_URL.
- Requires the staging access gate enabled and both TEST/LIVE checkout disabled. Refuses unapproved applicant activation.
- Does not read credential values, prove that encrypted DATABASE_URL points to isolated QA, send an email, generate a link or create an applicant.
- Its PASS is **configuration evidence only**. Real permitted recipient inbox delivery, Turnstile, QA DB binding attestation, single-use link redemption, applicant-only session, school approval, isolated provisioning and school MFA remain required.

### TEST billing/reconciliation job

- Reads the synthetic QA Neon control plane using the existing dedicated read-only auditor role and scoped TEST Paystack secret.
- Verifies one expected QA synthetic tenant, four original distinct uncertain TEST orders of GHS 1.00 each, still initiating with no provider ID, checkout URL or verified timestamp.
- Makes exactly four **Paystack TEST GET** transaction verification requests using those original references, then reads the local count again. No new checkout or retries.
- Prints only aggregate counts by provider status, never reference values, customer details, database URLs, provider response payloads or payment credentials.
- A 400/404 provider reply is classified as not_found **without marking local orders as failed**. Any exact successful TEST payment is flagged for independent signed webhook/MFA review, not automatically activated.
- Does not touch the earlier completed GHS 2.00 external LIVE merchant pilot or its deactivated page.

## Recorded evidence

Production Resend binding pair passed the protected serving-version audit in GitHub workflow run #12. The GHS 2.00 Live merchant payment succeeded and its payment page is Inactive; that is provider acceptance only, not a platform school subscription.

At the last read, isolated QA had zero applicant accounts and five historical billing orders: one activated and four uncertain initiating records. Production master had zero billing orders, zero billing events and zero enabled prices.

Applicant reliability and lifecycle code remains Draft PR #162. Paystack TEST/LIVE payment-domain guard remains Draft PR #161. Neither PR should be merged or deployed solely because mock tests pass.

## Next steps before applicant and commercial GO

1. Attest staging Worker's exact opaque DB secret target privately against the isolated QA Neon project, including provisioner credentials, before any staging mutation.
2. Obtain owner authorization for staging-only deployment of the validated applicant code, then test actual controlled Resend delivery, single-use 30-minute link, applicant password/login, denial, platform MFA approval, Basic/JHS and SHS tenant provisioning. Keep Nipe production untouched.
3. Reconcile the original four TEST orders read-only; verify Paystack signed webhook, duplicate rejection, MFA-backed approval and one-time licence code redemption for the isolated synthetic tenant, without a new LIVE charge.
4. Approve genuine Starter/Professional/Enterprise term/year prices, refunds/receipt/tax responsibilities, settlement procedures, school contract and Ghana privacy/DPA requirements.
5. Publish any production changes only after a separately approved gated rollout. Never enable applicant login, public checkout or Live collection solely because this metadata audit passes.

**Release status:** applicant Gate A NO-GO, commercial Gate B NO-GO. Complete DR is out of current scope, not certified; existing operational backups and data-protection safeguards are preserved.
