# School fee checkout pilot

This is a synthetic integration build. The synthetic app has no live switch or production migration. The separate delivery probe below has its own deployment workflow and protected test credentials. Do not run this SQL in a real school, the template or a database cloned from production. The only production-facing change in this phase is the numeric balance correction in PR #402.

## How to test

Run the School fees test-only checkout workflow on a pull request touching this directory. It requires no provider secrets. The build script creates a separate temporary copy of the application, checks the Worker types and adds test components to the parent Fees & Payments page and the accountant Overview tab. The workflow uses disposable PostgreSQL, mock Paystack responses and synthetic parent, child and school identifiers. The browser test captures the checkout panel at 390 and 1440 pixels. The handler test uses the selected items with a PostgreSQL transport and synthetic session in place of Neon authentication. These checks do not demonstrate provider acceptance or actual settlement.

For a local replay use a disposable Linux runner with Node 24 and PostgreSQL. Follow the commands in .github/workflows/school-fees-test.yml. Discard the temporary build and disposable database after testing. The source application, production Worker and production secrets remain unchanged.

## Provider sandbox requirements

1. Set up a separate synthetic-only environment and separate Paystack test integration. Do not use the subscription integration, production bindings, school records or real parent accounts. Keep all credentials in protected secret storage.
2. Use a synthetic school code such as FQA-000001 and matching isolated database edusentia_fqa_000001. Only in that database, run ledger.sql inside a transaction with SET LOCAL qa.synthetic='yes'. Verify the existing school finance schema, access role, guardian links, fees and ledger triggers first. Disable all external family notification sends.
3. Require independent review of each school ID, its official name and the recipient returned by the provider. Configure SCHOOL_FEE_TEST_MODE as synthetic-only, SCHOOL_FEE_TEST_SECRET as the restricted outbound test credential, SCHOOL_FEE_TEST_WEBHOOK_SECRET as the separate isolated integration signing credential, and SCHOOL_FEE_TEST_SCHOOLS as a protected JSON array. Each row needs id (tenant UUID), code, name, subaccount and approved (boolean). Never accept settlement accounts from a checkout form. Duplicate mappings are rejected. Never put keys into chat, a browser bundle, logs or source control.
4. Have the synthetic school administrator sign in with MFA, open the finance workspace, verify the approved destination and enable school fee tests. The separate external allowlist cannot be changed from this workspace. Changes to the configured destination invalidate the previous opt-in.
5. Register only the test Worker endpoint /api/test-school-fees/webhook with the isolated test integration. Use Paystack v2 Paystack-Signature with a dedicated whsec_ signing credential. Verify the raw bytes and allow at most 300 seconds of clock difference. The legacy header is only accepted when explicitly configured with a separate legacy test secret. Confirm the account supports that mode, Ghanaian channels, the subaccount fee bearer, zero platform charge, verification response fields and settlement reporting before progressing. Missing destination proof fails closed.
6. Exercise a partial payment, siblings, different schools, a missing guardian link, duplicate delivery, a concurrent manual payment, stale balances and a late success. Verify invoice allocations and receipts independently. Review orders marked review with the provider. Do not retry a charge based solely on a lost redirect. Check payment re-verifies with the gateway. A pending reservation expires after 30 minutes when the next order is reserved. A late verified charge must be reviewed.

## Live release gate

A posted receipt confirms that a charge was verified and allocated. It does not confirm that a bank settlement has arrived. Before any live use, complete the provider test, merchant onboarding and independent destination approval, audited MFA-protected change controls, reconciliation against actual payout reports, cancellation and refund handling, chargeback and dispute procedures, notification and receipt delivery tests, operational monitoring and an authorised controlled pilot. Obtain the school's fee policy, provider terms and Ghana compliance review. Keep school collections separate from subscription billing. No platform commission is configured in the prototype.

## Provider checks and exceptions

Run **School fee provider test (no debit)** from main as repository owner. The workflow needs three dedicated GitHub Actions secrets, SCHOOL_FEE_TEST_SECRET, SCHOOL_FEE_TEST_SUBACCOUNT and SCHOOL_FEE_TEST_BUSINESS_NAME. It checks the test recipient and initializes a GHS 1.00 hosted checkout. It never follows the checkout URL or authorizes a payment. It does not validate a completed charge, webhook delivery, a refund or bank settlement.

In the synthetic accountant overview, use Verify record on a posted payment and supply the provider settlement, refund or dispute ID. The Worker fetches the transaction and record independently and checks the school, reference, currency and amount. It never initiates refunds, acknowledges a liability or accepts a dispute. Repeating an already applied refund preserves the original receipts and adds no additional debits. A single-account partial refund or an exact full refund reopens the respective balances. Split partial refunds, disputes and inconsistent amounts require review. The accountant should consult the original allocations and provider case before making any adjustment. Never distribute an ambiguous refund proportionally.

A matched batch means the provider listed the payment in a successful settlement for the configured test recipient. Bank deposits and net fees still need independent reconciliation. Searches currently check the first 100 provider batches and the first 100 transactions in the selected batch. Missing evidence fails closed. Confirm all provider schemas with a dedicated test account. Signed refund and dispute events lacking a usable record ID or transaction reference require follow-up from the accountant screen. The test ledger lives only in disposable synthetic databases.

## Persistent rehearsal

Only use persistent.sql once on the empty FQA database in Edusentia-Paystack-Synthetic-QA. This fixture has simulated identities and simplified finance tables. Never migrate it to a school. The receiver workflow binds a restricted, expiring role. The owner credential remains in the protected QA runner. Before repeating a workflow, review the existing reservation. The rehearsal never repeats a charge for an existing order. Re-send only the matching test event to retry delivery. Unregistered tests do not post. Disable the synthetic activation to pause posting while preserving audit history.

## Ghana MTN sandbox

The owner-only school-fees-momo workflow on main creates a GHS 1.00 simulated charge on dispatch or when its workflow file changes. Every run creates a fresh test reference. Use only the restricted test credential and the approved synthetic recipient. Paystack may send test notifications to the merchant's configured test endpoint. The workflow polls transaction verification directly and leaves webhook settings alone. It checks the school destination, replays posting and discards the disposable ledger. This tests the charge API independently of the hosted checkout UI. It cannot prove bank settlement or webhook delivery.

## Nipe International School pilot readiness, 24 December 2026

Status remains blocked for real collections. [Sandbox evidence](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/51636358017) covers a synthetic school only. The GHS 1.00 test gave GHS 1.00 credit and one receipt. Paystack showed a GHS 0.02 processing fee and GHS 0.98 for the test school. Do not extrapolate a tariff from this example. The test recipient is unverified. The school webhook was delivered on retry. No payout was listed. The restricted test credential expires 31 December 2026.

### Delivery evidence and operational boundaries

Paystack v2 recorded **Delivered, HTTP 200** for the school URL on redelivery of the 24 December 2026 18:01 UTC MTN sandbox event. The separate legacy subscription URL remained pending. Do not resend to billing as part of a school test.

- [Ledger validation](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/51639725877) verified the payment by polling and tested exactly one receipt after replay in disposable PostgreSQL.
- [Receiver validation](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/51640923069) rejected unsigned input and independently verified a signed replay. [Persistent rehearsal](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/51642656733) received a new signed event on the first attempt with HTTP 200. Paystack redelivery resulted in two verified deliveries and a single GHS 1.00 posting, one receipt and GHS 544.00 remaining after reconnect. The original stateless probe now has a synthetic-only Neon posting function. It accepts only reserved test orders. Paystack delivers all test charge.success events from this merchant to it. It discards unrelated references.
- Deployment is restricted to main in the school-fees-webhook-test environment. The receiver uses a restricted outbound test key and a separate merchant test signing secret. Before expiry replace the restricted key in GitHub and redeploy via the receiver workflow. Recheck delivery in the Paystack test event history. Never copy these bindings into production.
- To stop the test, disable only the Edusentia School Fees QA test webhook, check pending events and retire the isolated edusentia-school-fees-hook-qa Worker through the approved Cloudflare deployment process. Preserve billing URLs and shared signing keys.

### Before a controlled pilot

1. Isolate the school-fee merchant webhook from subscription staging. A restricted key alone does not isolate merchant events. Verify a single continuous path from a signed payment through durable processing, duplicate suppression and receipt delivery in an isolated school staging system. Keep outbound credentials separate. Do not change billing callbacks.
2. Have the school and an independent finance approver verify its legal beneficiary, GHS settlement destination and approved fee bearer. Bind the verified recipient to the immutable tenant ID. Reject every other school and unverified mapping. Never promote the synthetic recipient.
3. Use a production-specific reviewed migration and opt-in. Verify the parent portal, accountant view, holds and receipt history against the same ledger. Confirm gross credits and separate processing expenses. Match transaction ID, reference and school to a successful payout batch and bank statement before expansion.
4. On any mismatch, disable new checkouts for that school. Preserve pending orders and receipts. Reconcile late payments with the provider before posting or refunding. Escalate unexplained differences to the school accountant. Keep manual collections available.

The school-fees-views workflow tests the fee components with a read-only snapshot of this synthetic ledger. It substitutes session identities and browser transport. Real Nipe sign-in, settlement, school approval and production database integration remain untested. Both the restricted key and test ledger login expire on 31 December 2026. Renew both through a reviewed QA credential rotation before relying on later tests.

## Mobile Money only

Online school fees accept only Paystack mobile_money in GHS. Do not offer bank transfer, bank debit or card. A school must nominate an eligible, institution-owned merchant wallet. Verify the provider, merchant identity, authorization, exact wallet, currency, beneficiary name and recipient code independently before enablement. Pause collections on changes. Never replace a failed wallet with another school or a bank. Reconcile gross tuition, fees and net merchant-wallet settlement. Sandbox MTN 0551234987 is a public synthetic fixture only. It is never evidence of a school's merchant eligibility.

### Temporary MoMo pilot simulation

Disposable synthetic databases only. Set `pilot: true` in the protected school entry for this exercise. Leave the existing fake MTN destination and test keys in place. Without an approval the pilot stays closed. The ordinary fixture remains available for regression testing. Never point this build at a real school.

1. The QA database owner inserts one synthetic approval into `fee_test.pilot_approvals` as in test.sql. Use distinct simulated school signer, independent reviewer and guardian tester IDs, separate school and provider evidence references and an expiry within 24 hours. References model review. They do not authenticate documents or establish Paystack permission.
2. The named school administrator activates the destination under MFA. Only the named linked guardian can reserve a single GHS 1.00 to GHS 5.00 checkout across all children. Even an interrupted attempt consumes this approval.
3. Disable before replacement. Inserting a fresh approval pauses the previous activation, including when reusing a destination. Require a fresh school activation. Late verified charges for a superseded approval go to review. Preserve prior payments and reconcile outstanding references before changing provider routing.

Live rollout remains blocked. Obtain written school authorization, verify ownership and confirm eligibility directly with Paystack Ghana. Then separately verify real settlement to the approved school wallet before wider access.

Suggested question for Paystack Ghana

> Can a Ghanaian school use a temporarily authorized personal MoMo wallet for one internal live settlement test through a platform subaccount before switching to the school's own merchant wallet? Please confirm beneficiary name rules, required documents, eligibility for MoMo-only settlement, and how pending settlements and refunds are handled during replacement.
