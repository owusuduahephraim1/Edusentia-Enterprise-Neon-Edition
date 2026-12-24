# School fee checkout pilot

This is a synthetic integration build. It has no live switch, production migration, provider credentials or deployment workflow. Do not run this SQL in a real school, the template or a database cloned from production. The only production-facing change in this phase is the numeric balance correction in PR #402.

## How to test

Run the School fees test-only checkout workflow on a pull request touching this directory. It requires no provider secrets. The build script creates a separate temporary copy of the application, checks the Worker types and adds test components to the parent Fees & Payments page and the accountant Overview tab. The workflow uses disposable PostgreSQL, mock Paystack responses and synthetic parent, child and school identifiers. The browser test captures the checkout panel at 390 and 1440 pixels. The handler test uses the selected items with a PostgreSQL transport and synthetic session in place of Neon authentication. These checks do not demonstrate provider acceptance or actual settlement.

For a local replay use a disposable Linux runner with Node 24 and PostgreSQL. Follow the commands in .github/workflows/school-fees-test.yml. Discard the temporary build and disposable database after testing. The source application, production Worker and production secrets remain unchanged.

## Provider sandbox requirements

1. Set up a separate synthetic-only environment and separate Paystack test integration. Do not use the subscription integration, production bindings, school records or real parent accounts. Keep all credentials in protected secret storage.
2. Use a synthetic school code such as FQA-000001 and matching isolated database edusentia_fqa_000001. Only in that database, run ledger.sql inside a transaction with SET LOCAL qa.synthetic='yes'. Verify the existing school finance schema, access role, guardian links, fees and ledger triggers first. Disable all external family notification sends.
3. Require independent review of each school ID, its official name and the recipient returned by the provider. Configure SCHOOL_FEE_TEST_MODE as synthetic-only, SCHOOL_FEE_TEST_SECRET as the separate test secret, and SCHOOL_FEE_TEST_SCHOOLS as a protected JSON array. Each row needs id (tenant UUID), code, name, subaccount and approved (boolean). Never accept settlement accounts from a checkout form. Duplicate mappings are rejected. Never put keys into chat, a browser bundle, logs or source control.
4. Have the synthetic school administrator sign in with MFA, open the finance workspace, verify the approved destination and enable school fee tests. The separate external allowlist cannot be changed from this workspace. Changes to the configured destination invalidate the previous opt-in.
5. Register only the test Worker endpoint /api/test-school-fees/webhook with the isolated test integration. This prototype uses Paystack's legacy HMAC-SHA512 test-secret signing mode. Confirm the account supports that mode, Ghanaian channels, the subaccount fee bearer, zero platform charge, verification response fields and settlement reporting before progressing. Missing destination proof fails closed.
6. Exercise a partial payment, siblings, different schools, a missing guardian link, duplicate delivery, a concurrent manual payment, stale balances and a late success. Verify invoice allocations and receipts independently. Review orders marked review with the provider. Do not retry a charge based solely on a lost redirect. Check payment re-verifies with the gateway. A pending reservation expires after 30 minutes when the next order is reserved. A late verified charge must be reviewed.

## Live release gate

A posted receipt confirms that a charge was verified and allocated. It does not confirm that a bank settlement has arrived. Before any live use, complete the provider test, merchant onboarding and independent destination approval, audited MFA-protected change controls, reconciliation against actual payout reports, cancellation and refund handling, chargeback and dispute procedures, notification and receipt delivery tests, operational monitoring and an authorised controlled pilot. Obtain the school's fee policy, provider terms and Ghana compliance review. Keep school collections separate from subscription billing. No platform commission is configured in the prototype.
