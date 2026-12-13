# Workflow-Free GHS Subscription Price Management

**Project:** Edusentia Enterprise Neon Edition, Nana K IT Solutions Consult.

**Goal:** Once installed and approved in production, the Platform Super Administrator can change and activate GHS subscription tariffs directly in the **Licensing** workspace. Individual future tariff changes require **no GitHub Run workflow**, Cloudflare deployment or manual database update.

## Previously verified production baseline

- Serving Cloudflare API currently processes real Paystack Live subscriptions, registration, email and school-admin reset. The **generic main Worker deploy is deliberately blocked** because it would overwrite the protected live-commerce version with payment-disabled source defaults.
- The six already-approved public GHS amount combinations are Starter term GH₵2.00/year GH₵5.00, Professional term GH₵2.00/year GH₵10.00, Enterprise term GH₵2.00/year GH₵20.00, with approved SHA-256 `68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a`.
- Pricing must be authorized from authenticated server state. Browser-submitted prices and toggle flags never independently authorize Paystack charges.

## New tenant-independent master-only workflow

1. **Edit draft:** Platform Super Admin signs in with verified MFA/AAL2, opens **Licensing → GHS subscription prices**, selects a plan and academic term/year, and saves a *draft*. The live six-price schedule remains unchanged; no merchant downtime or live price drift is introduced.
2. **Review:** All six proposed price/availability combinations are displayed together, including unchanged items. The server computes a canonical SHA-256 across [plan, period, amount in pesewas, enabled] for all six.
3. **Activate:** Owner reviews six prices, types `APPROVE LIVE GHS PRICES`, supplies a written business reason of 30–500 characters and a fresh **6-digit authenticator code**. The API verifies real TOTP against the existing secured factor and passes the current authenticated platform session ID plus expected revision/hash into a protected PostgreSQL function.
4. **Atomic commit:** PostgreSQL serializes price changes through one locked singleton, verifies the MFA platform session, exact digest, full schedule, allowed amounts and optimistic revision, then commits all selected prices in one transaction. Immutable schedule revision, approved snapshot, approver, reason and audit log are stored. Failed or stale confirmations produce no live price changes.
5. **Checkout:** The existing Paystack Live enablement, verified merchant mode, signed webhook, tenant gates, purchase idempotency, quote authority, paid-order verification and licence-code approval remain intact. The Worker checks revision 0 against the original Cloudflare-pinned commercial SHA or checks revision 1+ against the immutable database-approved six-price digest. Any inconsistent live row fails closed before provider initialization.
6. **Historical records:** Previous orders, receipts, payment amount/reference, authorizations, licence coverage, school academic data and existing tenant databases remain untouched. Customer renewals use then-current authorized sale prices.

The change does **not** enable unfulfilled add-ons, automatic subscription renewals, customer refunds or new Paystack transactions.

## One-time initial production activation

Code is developed on PR #292. Passing pull-request CI or merging code alone **does not deploy it**.

Perform only after checked synthetic and whole-Worker tests pass:

1. Review/merge PR #292 into `main`. The generic `Deploy Cloudflare Worker` workflow is expected to fail closed, **do not turn on its production billing override** or deploy unchecked `main`.
2. In GitHub Actions open **Workflow-Free GHS Pricing Initial Production Release (OWNER-PROTECTED)**, choose `main` and enter `AUTHORIZE_WORKFLOW_FREE_GHS_PRICING_INITIAL_RELEASE`. This is the **single initial protected feature rollout**, not a per-price-change workflow. Approve the existing `paystack-live-verification` environment when GitHub requests owner approval.
3. The workflow verifies the exact primary production Neon `br-billowing-sun-b5jctvmk` control database, all six original approved prices, current 100%-serving Live Paystack/email/reset Worker, secret descriptors and R2 binding. It applies **only** `database/migrations/0025t_workflow_free_billing_price_approvals.sql` to the master database; before/after academic/customer/order/price fingerprints must not change.
4. The Worker candidate is reconstructed from frozen approved commercial source (baseline repo SHA `832bda76`), overlays **only** the reviewed `worker/src/subscription-billing.ts` addition, preserves live Paystack/email/reset bindings, compiles and performs Wrangler dry-run. It is uploaded with **zero traffic**, checked for exact non-secret binding parity, and only then promoted to 100% with health checks and automatic restoration to the *previous payment-enabled Worker* on failure.
5. Successful initial Worker release triggers the independently gated **Deploy Cloudflare Application Pages** workflow to publish the new Super Admin UI at `app.edusentia.com`. Its independent source-asset parity check must pass before claiming production UI completion.
6. Sign in with real Platform Super Admin MFA, open Licensing and **observe** active prices and revision 0, with zero drafts. Stage a reversible draft without publishing, verify the old live customer quote remains unchanged, then publish only a genuinely business-approved replacement schedule. Verify one further price-only revision entirely within the UI. Do not make a real-money test charge merely to prove a price change.

## Exception handling

- An invalid TOTP code, stale six-price digest, expired session, unknown tenant or altered amount fails closed.
- Partial/no changes to the original six prices do not create a new approval revision.
- If initial Worker deployment or custom-domain Pages publication fails, do not call the feature live. Investigate the protected run. The original Live Paystack serving Worker and prices must stay in service.
- If a later approved tariff revision needs an emergency Worker rollback, the older pinned Worker may fail closed against updated prices. This prevents incorrect charges, but Finance must coordinate safe re-approval or a separately protected remediation. Never silently alter an already verified paid order to force a checkout.
- Do not modify any protected Paystack key or signed webhook configuration to enable price editing.

**Developed by Nana K IT Solutions Consult.**
