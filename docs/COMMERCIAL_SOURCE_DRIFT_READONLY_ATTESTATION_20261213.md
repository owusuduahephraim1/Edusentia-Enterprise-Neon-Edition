# Frozen Commercial Source Drift: Read-Only Evidence and Safe Reattestation

**13 December 2026.** Source-only engineering finding. This document is not an owner approval to deploy, change billing prices, contact Paystack, alter a merchant, send emails, or change Cloudflare traffic.

## Verified GitHub facts

- Frozen commercial source pinned by `scripts/platform-email-build-live-candidate.mjs`: `326208096b4e1c64b5bfd5cba79688e89216cc7c`.
- Main snapshot examined: `968cdb498e304e7a1ba253eeda7c79f4b2ae170c`.
- Compared exact tracked source: `worker/src/subscription-billing.ts` differs (GitHub comparison: 73 additions, 23 deletions) and `worker/src/applicant-onboarding.ts` is unchanged.
- The newer billing code adds staged price drafts, an immutable approved revision/digest and an explicit current-session TOTP check before activating a new price schedule. These features require independent functional and security evaluation; their presence alone does not make them approved production source.
- Existing guard `PLATFORM_EMAIL_BUILD_PAYMENT_OR_APPLICANT_SOURCE_CHANGED` correctly rejects this mismatch. Do **not** replace its frozen hash with main HEAD merely to obtain a green check.
- Report-card draft PR #301 changes only frontend/report tests and documentation; it cannot and must not authorize commercial code.

## Read-only reproducible inspection

`node --test tests/commercial-source-drift-readonly-attestation.test.mjs`

`node scripts/commercial-source-drift-readonly-attestation.mjs`

Both scripts inspect the tracked Git source and an immutable pinned commit only. They print source hashes and exact-match flags, not sensitive code, prices, credentials, customer data or runtime secrets. They cannot deploy or contact an external service. The diagnostic **must** produce disposition `OWNER_PROTECTED_LIVE_SOURCE_REATTESTATION_REQUIRED` for current branch source. If a future revision matches the old frozen source, the diagnostic still does not approve an upload.

## Separate owner-protected reconciliation requirements

1. **Identify actual serving Worker**, not just main: authorized Cloudflare metadata attestation for the 100%-serving version, its immutable version ID, binding identity, route, hashed bundle provenance and verified rollback version. Use read-only Cloudflare APIs. Protect platform credentials under existing GitHub environment controls.
2. **Reconcile approved pricing.** Verify existing six-plan commercial SHA/digest and actual approved SQL revision; verify the live Worker source supports the deployed database schema and current license logic without changing any orders or prices.
3. **Independent billing review.** Compare source bundles at the original frozen commit, currently serving version and reviewed new source; classify every changed payment operation, new MFA requirement, webhook behavior and settlement/reconciliation path. Keep FEC, Nipe and other tenants isolated.
4. **Protected inactive candidate.** Only after the owner confirms the exact new billing source and change list, construct an independent zero-traffic candidate with audited inherited secrets/R2/crons, run synthetic PostgreSQL and Paystack GET-only tests, and show code and binding parity with approved commercial baseline.
5. **Protected owner approval.** Require an explicit owner-gated release workflow, controlled rollback and genuine post-release read-only verification before changing the frozen commercial baseline. Never silently rebaseline within a report-card PR.
6. **Independent report-card release.** Re-run report visual acceptance, actual Nipe authorized template match and protected release checks; preserve historic PDF revisions and old templates.

Existing read-only supporting workflows include `.github/workflows/frihands-gh2-live-serving-baseline.yml` and `.github/workflows/nipe-paystack-serving-webhook-readonly.yml`. The former requires an owner `workflow_dispatch` on main with `ATTEST_FEC_GH2_SERVING_ROLLBACK_READONLY` and a protected environment approval. Neither diagnostic is a substitute for an actual source-to-serving-bundle attestation.

## Decision

**NO-GO for change of commercial baseline or production rollout without independent serving-version evidence.** Source-only PR #301 may continue synthetic UI/PDF validation; its Nipe Basic 1–6 currently approved PDF remains untouched and the new `Verify A4 match` and no-delete safeguards remain in protected draft.

