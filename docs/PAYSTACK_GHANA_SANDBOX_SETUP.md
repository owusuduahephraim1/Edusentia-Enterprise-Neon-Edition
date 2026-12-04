# Edusentia Paystack Ghana sandbox setup and release evidence

## Merchant prerequisites
- Paystack owner: Nana K IT Solutions Consult.
- Enable two-factor authentication in Paystack before live transactions. The provided dashboard screenshot displays a 2FA warning.
- **Switch the Paystack dashboard from Live to Test mode** using the top-right toggle before modifying keys or webhook URLs. Do not update Live settings yet.
- Go to Settings > API Keys & Webhooks > API Configuration - Test Mode. The API secret begins with sk_test_. The distinct modern webhook signing secret begins with whsec_.
- Never paste keys into chat, commits, screenshots, or frontend JavaScript.

## Test-mode dashboard URLs
Confirm the corresponding staging deployments are accessible before saving these URLs.

| Paystack Test Mode field | Value |
|---|---|
| Callback URL | https://edusentia-library-staging.pages.dev/payment-return.html |
| Webhook URL | https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev/api/billing/paystack/webhook |

Edusentia sends a per-checkout callback URL restricted to the exact authorized application origin; the configured Paystack test callback is a fallback. This must never be used to prove payment status.

## Protected environment settings
1. In GitHub repository Settings > Environments, configure a protected environment named paystack-sandbox. Add GitHub Actions secret PAYSTACK_TEST_SECRET_KEY with a key from Paystack **Test Mode**. Restrict manual workflow execution if the account supports required reviewers.
2. Add secrets PAYSTACK_SECRET_KEY (the test-mode sk_test_ key) and PAYSTACK_WEBHOOK_SECRET (separate whsec_ signing secret) to the **Cloudflare staging Worker**, not source code or the live Worker.
3. The staging Worker must use an isolated test Neon branch and synthetic tenant. Do not point staging transactions at production school data.
4. Only after validation and review, set staging PAYSTACK_MODE=test, BILLING_CHECKOUT_ENABLED=true, PAYSTACK_LIVE_APPROVED=false. Keep live production PAYSTACK_MODE=disabled, BILLING_CHECKOUT_ENABLED=false, PAYSTACK_LIVE_APPROVED=false.
5. Verify the staging frontend, callback page and HTTPS Worker webhook endpoint are actually deployed and reachable. A configured URL alone does not imply availability.

## Provider-backed acceptance
The feature branch adds a strict test-only Node script, scripts/paystack-sandbox-provider-acceptance.mjs, and a manual GitHub workflow, .github/workflows/paystack-sandbox-provider-acceptance.yml.

The workflow is manually available after the reviewed workflow has been published to the default GitHub branch; do not mistake its presence only on a pull-request branch for a runnable workflow.

1. Run initialize mode using 100 pesewas (GH₵1.00). This makes an authentic Paystack **test-only** checkout and writes its reference and checkout URL to the GitHub job summary.
2. Use Paystack's official sandbox payment method to complete the synthetic transaction.
3. Run verify mode with the same reference and amount. The script insists on Paystack status success, the reference, GHS currency and the authorized amount, and refuses every key that is not sk_test_.
4. Separately test an end-to-end synthetic Edusentia school checkout, the signed test webhook, payment confirmation, Super Admin authorization, code issue and secure redemption. Provider API success does not, by itself, prove the Edusentia integration.

## Master Neon migration and editable introductory prices
On December 4, 2026, a master recovery snapshot was created, the billing migration was validated on an isolated Neon validation branch, and the additive migration was applied to the master. Six introductory prices were seeded with enabled=false.

| Plan | Academic Term | Academic Year |
|---|---:|---:|
| Starter | GH₵299 | GH₵799 |
| Professional | GH₵699 | GH₵1,899 |
| Enterprise | GH₵1,499 | GH₵3,999 |

The prices are intentionally not purchasable until reviewed and enabled by the Platform Super Admin after the production release. At migration verification, the master had zero paid billing orders and zero enabled prices.

## Go-live hold
Do not enable real payments without merchant 2FA and live-merchant approval, protected production secrets, sandbox payment and signed-webhook acceptance, transaction reconciliation, refund/dispute procedures, production backup, approved prices, authorized deployment and a rollback plan.

Do not assume this guide, schema migration or automated simulation proves real Paystack provider-backed acceptance. The merchant test credentials and approval are still necessary.

Official references:
- https://paystack.com/docs/v2/gh/payments/online/quickstart
- https://paystack.com/docs/v2/gh/developer-tools/integration/webhooks
- https://paystack.com/docs/v2/developer-tools/integration/api-keys


## Cloudflare Pages staging and database blockers, updated 2026-12-04
A protected GitHub staging bootstrap created the exact **edusentia-library-staging** Pages project with production branch **teacher-library-staging**. The resulting static Pages deployment passed public checks for the reviewed **config.js** and payment-return page, including same-origin callback query preservation. Public URL: https://edusentia-library-staging.pages.dev . GitHub evidence: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47382381773 .

The Cloudflare API read-only inventory also confirmed:
- Dedicated staging R2 bucket: **exists**.
- Dedicated staging Pages project: **created and verified**.
- Dedicated staging API Worker script: **not yet created/deployed**.

The GitHub staging environment has the Cloudflare API token and account ID but is **missing** these required protected secrets:
- TEACHER_STAGING_WORKER_NEON_URL
- TEACHER_STAGING_ADMIN_NEON_URL
- TEACHER_STAGING_SESSION_PEPPER
- TEACHER_STAGING_QA_TEACHER_EMAIL
- TEACHER_STAGING_QA_TEACHER_PASSWORD

Required GitHub staging environment variables are also absent:
- TEACHER_STAGING_NEON_HOST
- TEACHER_STAGING_QA_TENANT_CODE
- TEACHER_STAGING_TENANT_DB

**Do not use a normal Neon branch cloned from the production branch as the public staging database.** Such a branch may inherit real tenant records. The pre-existing staging quarantine checks require clean synthetic-only data, a separate approved Neon host, restricted Worker access, and a BYPASSRLS read-only audit. An independent empty QA database/project or a securely established schema-only copy is required. The existing production-connected validation branches are not a substitute.

When those values and a clean synthetic QA school have been provisioned, the already-present Teacher Library staging workflow can be authorized for this Paystack PR using the dedicated repository variable **PAYSTACK_STAGING_PR_ENABLED=true**. The variable defaults to absent/false, so no Worker deployment is allowed now. The workflow will still verify clean data, exact Neon host, distinct Worker and R2 resources, dedicated Pages project, and restricted credentials before deploying.

The Pages bootstrap workflow completed successfully. It now requires the separate GitHub variable **PAYSTACK_STAGING_PAGES_PR_ENABLED=true** before any later automatic republish; leaving that variable unset prevents additional unattended Pages writes. The Paystack Test Mode callback URL can now point to the verified **payment-return.html** page. Do not enter or activate the Test Mode webhook URL until the staging Worker exists and its signed webhook endpoint is reachable and properly configured.

Even after the Worker is deployed, billing must remain disabled while separate Paystack test keys, webhook signing secret, QA administrator MFA, and end-to-end webhook/code-redemption tests are completed.


## Verified QA tenant compatibility installation
On 2026-12-04, the protected GitHub QA bootstrap run [47400033156](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47400033156) completed successfully on the **separate synthetic Neon project only**. Direct read-back confirms 135 tenant migrations through `0101_sba_csv_import`, exactly one synthetic tenant `QA_EDUSENTIA_BILLING`, and zero authenticated users, student records, or user profiles. The QA master has 31 migrations, zero tenant records or billing orders, and six *disabled* price records. The certified audit RPC is accessible to the restricted Worker runtime.

The one-time repository variable `PAYSTACK_QA_BOOTSTRAP_PR_ENABLED` should now be set to `false`. Do not deploy the staging Worker until its separate worker/auditor connection strings, test session pepper, QA identity, and R2 safeguards are verified. This QA bootstrap does not activate production or sandbox billing.


**Later QA inventory update (2026-12-04):** the earlier 31-migration/zero-control-tenant description above was a historical checkpoint. The isolated QA master now has 33 migrations and one synthetic *provisioning* control-plane tenant, zero school logins and billing orders, and both proposed add-ons disabled. See `docs/EDUSENTIA_SUBSCRIPTION_RELEASE_TRACKER.md` before treating any staging claim as launch approval.
