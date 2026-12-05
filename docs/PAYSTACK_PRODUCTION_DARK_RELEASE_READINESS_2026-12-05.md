# Edusentia subscription billing: production dark-release readiness

## Latest verified release state: master migrations installed (December 5, 2026)

- The repository owner **explicitly approved** production master migrations `0025h` to `0025k` with live Paystack disabled. All 16 SQL statements were applied to the Neon production `main` branch **master database `edusentia` only**, in one transaction as `edusentia_owner`; PR #115 code was not deployed or merged.
- Independent postcommit read-back found all five migration markers (`0025g` through `0025k`), two preserved existing active school records, **zero** existing schools requiring paid activation, zero billing orders/events, zero enabled subscription or add-on prices, zero applicant accounts, two disabled/nonfulfillable add-on catalogue entries, and read-only Worker add-on catalogue grants. The historical single authorization is unchanged.
- NIS has a qualifying encrypted full backup and passed recovery check. WWM's precise onboarding-only exemption passed a scan of all 142 public tables. A recoverable Neon production snapshot `snap-delicate-frost-b5mzoid4` was created and tested in an isolated branch. Offsite project-wide export was not verified.
- The latest tested code head `1c01f52c` passed Worker, Teacher Library, billing SQL, applicant SQL, Ghana CASS and Cloudflare asset checks; current release adjustments require new CI before merge. The frontend deployment change detection is being hardened to guarantee backend-first publication.
- **Hold remains:** PR #115 is open, live Paystack is disabled, and no new production Worker/Pages code has been released. No independent PR review has been submitted. Before merging, complete the controlled code-release sign-off, set the short-lived owner-managed repository approval `PAYSTACK_PROD_CODE_RELEASE_APPROVED=true`, verify source payment flags are disabled, and identify the rollback owner and release window. Set that approval back to `false` after code publication. Activating real payments requires a separate commercial authorization.


## Production migration ownership preflight (December 5, 2026)

- **Private validation passed:** all 16 statements from migrations `0025h` to `0025k` were applied together as `edusentia_owner` in the already private `validation/subscription-billing-20261204` Neon branch. Read-only validation found five migration markers, two unchanged tenant-control records, no billing orders, zero enabled base/add-on prices, and `SELECT`-only Worker access to the add-on catalogue. Production `main` still has only `0025g` and has not changed.
- **Critical privilege boundary:** production deployment uses `edusentia_runtime`, which has **no CREATE privilege** on the master `platform` or `app` schemas. Running new owner-only DDL with that identity would fail, possibly after partially applying earlier migrations.
- Updated the protected deployment workflow to require owner-applied versions `0025g` through `0025k`, both new master tables, and read-only Worker catalogue grants **before any master/tenant database installation**. Missing prerequisites abort the code release with no schema writes. `edusentia_runtime` must not receive broad CREATE.
- A separately approved, audited owner-maintenance session must install pending master migrations `0025h` through `0025k` in order before enabling the one-time production code-release approval variable. The production owner credential stays protected, never copied into GitHub code or chat.
- Hardened push-change inspection by capturing `git diff --name-only` before `grep -Eq`, avoiding a `pipefail`/SIGPIPE false negative. Also includes the new school-access routes and operational integration files in the sensitive change set.


## Verified checkpoint: staging closeout and recoverability (2026-12-05, 07:48 UTC)

- The protected QA closeout workflow **passed all steps** in [run #47495540858](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47495540858). The isolated staging Worker now has checkout/provider/webhook signing disabled, its `PAYSTACK_SECRET_KEY` binding is confirmed absent from the Cloudflare settings API, essential school database/session bindings remain, school smoke passed, and the existing QA payment/licence ledger remained intact.
- Scheduling correction `a9436b5f` moved the shared staging Worker concurrency lock into the three conditional jobs. A skipped opt-in workflow no longer holds the shared workflow-level lock. The latest Worker Quality Gate and release-asset checks passed.
- **Owner follow-up:** reset GitHub Actions variable `PAYSTACK_QA_CLOSEOUT_PR_ENABLED=false`, and remove or disable only the TEST webhook destination in the Paystack TEST merchant dashboard. Repository Actions variables and Paystack merchant dashboard settings are not readable through the current GitHub connector; their final state is **unconfirmed**.
- A fresh manual Neon production-main snapshot `edusentia-pre-subscription-dark-release-2026-12-05` was created at 07:47 UTC and restored, **without finalize**, to a separate protected recovery-validation branch `recovery/validate-subscription-dark-release-20261205`. Read-only checks matched the live master on 48 database entries, six disabled GHS plan prices, zero billing orders, zero billing events, one historical authorization, and two tenant-control records. The original production main branch was not replaced or deployed.
- This establishes a Neon snapshot recovery checkpoint and **basic** restored schema/ledger consistency, not an independently encrypted off-platform backup or complete tenant recovery acceptance. A fresh verified encrypted full school backup and passed recovery test are mandatory for all operational schools under `scripts/verify-teacher-production-backup-readiness.mjs`. The current connector database role was denied SELECT on tenant `public.backup_exports`, so no successful tenant-backup assertion is made.
- Production master currently records `0025g_platform_subscription_billing`; migrations `0025h` through `0025k` are still pending. They must be independently reviewed and validated before the protected production deployment.
- **Decision unchanged:** PR #115 remains unmerged. `PAYSTACK_PROD_CODE_RELEASE_APPROVED` has not been enabled. Live Paystack collections remain disabled. Full code review, encrypted tenant backups/restore evidence, explicit code-release authorization, rollback owner and maintenance window remain required.

Date: December 5, 2026
Change: PR #115, school subscriptions with Paystack checkout, controlled approval and licence redemption.

## Release decision
**STAGING TEST ACCEPTED. PRODUCTION CODE RELEASE HELD. LIVE COLLECTION NOT AUTHORIZED.**

Passing TEST payment, licensing and signed-webhook acceptance proves the isolated integration can function. It does not authorize live payments, merchant settlement, new real-school entitlements, or direct deployment to production.

## Verified end-to-end isolated QA evidence
- A genuine Paystack **Test Mode** GH₵1.00 Starter / Academic Term Mobile Money checkout succeeded for the dedicated synthetic QA tenant, not a real school.
- The exact order was confirmed against Paystack by the authenticated Worker, recorded once as paid, approved by the MFA-backed Platform Super Admin, and redeemed once by the QA School Administrator.
- Master and isolated school databases both reported an active Starter licence for the approved term; the restricted school dashboard and operations became accessible.
- A genuine Paystack-generated `charge.success` event initially returned HTTP 403 due to legacy signing being skipped whenever Paystack also supplied its modern signature header. The verifier was changed to respect the **explicit** signing mode, with strict HMAC validation in both modes and no modern-to-legacy fallback.
- A protected, post-activation webhook-only repair deployed successfully (GitHub run 47491571168, attempt 2).
- The actual Paystack TEST event was **Delivered, HTTP 200**, response `{"ok":true}`, following one resend. The school licence and financial audit stayed intact.
- Final QA master: five orders total, **one** activated verified TEST payment and four historical unpaid attempts; one consumed authorization, zero unused authorizations, one `payment_verified` audit event.
- The staging source has TEST checkout disabled; the deployed webhook-only Worker continues to hold the TEST API key until a separately authorized closeout retires it. Never assume disabling a GitHub repository variable removes an already-deployed Cloudflare secret.

## Verified current production baseline (read-only)
- Production Neon project: `Edusentia-Enterprise-Neon-Edition`, branch `main`, control database `edusentia`.
- `platform.billing_orders`, `platform.billing_events`, `platform.billing_prices`, and `platform.plan_authorizations` exist.
- **Zero** production billing orders and **zero** production billing events at the checked time.
- Six configured GHS subscription prices, all **disabled**. These amounts have not been commercially approved for live collection.
- **One pre-existing** `platform.plan_authorizations` record was present. It must be reviewed in its original operational context; it is not evidence of a Paystack payment.
- `platform.billing_addon_prices` **does not yet exist** on production. PR migrations `0025i_platform_billing_addons.sql` and `0025k_platform_billing_addon_catalog_read.sql` are pending; do not enable or sell add-ons.
- Production source `worker/wrangler.jsonc`: `PAYSTACK_MODE=disabled`, `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_LIVE_APPROVED=false`, `PAYSTACK_WEBHOOK_SIGNING_MODE=disabled`.
- Read-only inspection of `app.backup_exports` and `ops.backup_storage_objects` found no entries. This **does not prove that no external backups exist**, but a verified current production master/tenant backup and a restore test have **not** been established by this inspection.

## Code release gate, separate from live-payment gate
The production Worker workflow is triggered by a push to `main` that changes `worker/**` or `database/migrations/**`. Merging PR #115 without a hold could therefore apply master and tenant migrations and deploy a Worker even if live payments remain disabled.

A protective check is now part of the **feature branch's** `.github/workflows/deploy-worker.yml`:
1. On billing-related production pushes, require a specifically reviewed repository variable `PAYSTACK_PROD_CODE_RELEASE_APPROVED=true`.
2. Otherwise fail **before** dependency installation, database migrations, or Worker deployment.
3. Validate from source that all **four** production payment switches remain disabled even with approval.
4. Manual production Worker dispatch on a billing-enabled source tree also requires this approval.
5. Set the approval back to `false` immediately after the authorized code release. This gate authorizes **code publication only**, not real-money collections.

The existing GitHub Pages workflow defers backend-changing frontend publication until the production Worker workflow succeeds. Never directly merge/publish billing routes out of sequence.

## Explicit staging closeout
`.github/workflows/paystack-qa-staging-closeout.yml` is a separate one-time, protected PR workflow:
- It requires `PAYSTACK_QA_CLOSEOUT_PR_ENABLED=true` and all other conflicting QA flags **false**.
- It checks the exact synthetic project, staging host, tenant, five existing orders, one settled QA order, one used code, active licence, and no other tenants.
- It deploys staging with **checkout, Paystack mode, and webhook signing disabled**, while preserving the school's database connection and sessions.
- It verifies staging school health and that the webhook refuses processing in disabled mode.
- Only after those checks does it delete the **staging** `PAYSTACK_SECRET_KEY`; it verifies the binding is gone and that normal staging school operations remain available.
- It repeats the read-only QA ledger verification, then the owner must reset `PAYSTACK_QA_CLOSEOUT_PR_ENABLED=false`.
- Since Paystack's TEST account still points at this retiring endpoint, remove or disable the synthetic TEST webhook destination in the Paystack dashboard **after** closeout. Never modify the live Paystack webhook configuration as part of QA cleanup.
- This workflow was added **but not authorized/executed**. The current active QA licence and TEST webhook state must not be described as retired yet.

## Production dark-release prerequisites (HOLD until every item is verified)
1. Produce and verify a **fresh encrypted production master and tenant backup**. Demonstrate a restore into an isolated safe destination. Verify the actual production recovery-point and restore objectives.
2. Review the **full PR #115** for unintended changes beyond subscription billing (Teacher Library, registration, school access, frontend, and QA-only workflows). Keep synthetic credentials, example identities, and TEST-only migration seeds out of live service configuration.
3. Verify all master migrations are additive and reversible in a validated branch: `0025g` through `0025k`. The existing production master already has some subscription schema; migrations must be **idempotent**. Do not run any master-only SQL on individual school databases.
4. Verify production service-login least privilege: the addon catalogue is SELECT-only for the Worker, no update/insert/delete grants, and every addon stays disabled until independently implemented fulfilment.
5. Check school access and MFA policies in an environment containing only synthetic records. Existing operational tenants must not be downgraded, reactivated, or assigned paid entitlements by the migration.
6. Require passing Worker Quality Gate, SQL tests, asset-release verifier, and production preflight. Investigate any failing workflow rather than interpreting skipped checks as passes.
7. Agree a maintenance window and the code-release rollback owner. Only then temporarily set `PAYSTACK_PROD_CODE_RELEASE_APPROVED=true`, merge the reviewed PR, and monitor production Worker migrations/deployment plus frontend availability. **No live payment flag or live secret is enabled at this stage.**
8. Post-deployment, verify public health, login and school operations, unauthorized billing API rejection, inactive checkout, zero enabled prices, and that current schools retain their correct licences. Reset the code-release variable to `false`.

## Separate live collection prerequisites (NO-GO today)
- Merchant legal/financial ownership, Paystack live activation and 2FA, approved settlement bank and payment channels.
- Approved final GHS price schedule for all six plan/period combinations; no TEST GH₵1.00 price may appear in production.
- Dedicated `sk_live_` storage **only** in the protected production Worker, real `whsec_` (modern) or approved legacy HMAC key configuration, and real signed webhook verification under the selected merchant's active signing mode.
- Real-world settlement reconciliation, fiscal/compliant receipts, accounting review, refunds, disputes and reversals, customer support and incident response. Existing read-only billing reconciliation is not a complete settlement or refund system.
- Licence and renewal operational policies: academic calendar period review, expiry reminders, grace period, chargeback/reversal handling and support escalation. Do not claim subscription auto-renewal or automatic messaging where these are unimplemented.
- Independent owner sign-off and a **separate** live enablement change for `PAYSTACK_MODE=live`, `PAYSTACK_LIVE_APPROVED=true`, `BILLING_CHECKOUT_ENABLED=true` after all prerequisites pass. Do not combine code merge approval with live switch approval.

## Rollback principles
- If a dark code release fails, disable any collection switches (they should already be false), preserve billing records and auditing, and roll back Worker/Pages code to a verified prior deployment. Do not delete any production billing table, historical payment, authorization, or registration record.
- Applied additive master migrations should not be automatically reversed or dropped on incident; assess data compatibility before schema rollback.
- Paystack signing failures: pause new checkout, preserve the original references, verify exact transactions directly with Paystack, and repair the webhook independently. Never retry an uncertain charge automatically.
- Record the actual deployment SHA, backup identifiers (restricted), deployment/rollback times, CI evidence and final owner approvals in the release log.

**Next required owner action:** after independent review of the QA baseline, use the *one-time protected QA closeout gate* to retire the staging TEST payment secret. A separate sign-off will be required before any production code merge or live-payment activation.
