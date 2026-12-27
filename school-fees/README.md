# School MoMo release candidate

This directory is excluded from normal application builds. Running node school-fees/build.mjs at the repository root creates a temporary Worker and frontend tree. The provider transport is locked in source. No environment variable unlocks it. The Nipe owner authorized the disabled database installation independently of live payment release. No further staging run or written eligibility confirmation is required for that installation. Keep the Worker and payment credentials out of production until live release review.

## Controls

- Each school starts disabled. Each protected SCHOOL_MOMO_ROUTES entry binds the exact tenant UUID (id), name, code, approved flag, current flag, unique provider subaccount and national MTN wallet number (wallet). Keep this mapping in protected secrets. Never reuse a wallet or subaccount across schools. Retain old routes with current false for refunds. By default the Worker compares the school name, network, full number, account type, verification and charge rate on the provider record. Only the masked number reaches the administrator.
- For staging, use a dedicated tenant transaction with fees.expected_tenant set locally to the reviewed UUID before install.sql. The migration assumes existing finance tables, receipt generator, hold function, guardian links and runtime role. It is a one-time migration. The protected Nipe job installs only the disabled database layer. Insert approvals only through an independent database operator after verifying the school and Paystack evidence. For normal school routes, bind wallet_digest to the lowercase hexadecimal SHA-256 of the UTF-8 string `tenant-uuid|subaccount|national-wallet-number` computed from the independently verified details. Keep this identifier private. Record separate references, school signer and reviewer. The database does not validate the evidence itself. A personal pilot requires a named tester and expiry within 24 hours. Never omit both except for a verified institution-owned merchant destination. A new approval pauses collections. Require fresh MFA activation by the designated school signer.
- Use dedicated restricted SCHOOL_MOMO_SECRET and v2 SCHOOL_MOMO_WEBHOOK_SECRET credentials separate from subscriptions. SCHOOL_MOMO_ENABLED must be yes for new reservations. New orders require a current matching activation and available approval. Only verified MoMo charges may post to the existing ledger. Parents see their payment history. Staff with MFA can check provider evidence. Existing parent receipt downloads use the original school ledger. The payment panel shows in-app updates. It does not send email or SMS.
- Disable the school before replacing any wallet. Reconcile all pending references and outstanding settlements first. Provision a new subaccount, retain historical routes, append a new approval and reactivate. Never edit a previously used provider destination in place. For rollback stop reservations, keep the webhook and history available for reconciliation and preserve the audit, refund and allocation rows. Do not drop a funded ledger.
- Verify record uses Paystack IDs. It never initiates a refund. Matched means the transaction appeared in a successful provider settlement. Independently verify final wallet credit. Disputes and ambiguous refunds require finance review. A lookup miss after up to five pages must be investigated with the provider.

## Temporary beneficiary (isolated candidate only)

Use a separately approved route with the official school name unchanged. The optional protected field `pilotHolder` must match the verified subaccount name under the shared name comparison below. If Paystack also supplies an account name it must agree. Never infer that the school owns a personal wallet. Verification of the number alone does not establish school authorization or Paystack eligibility.

For this route the independent operator must set `personal_pilot=true`, supply the designated tester, expiry, signer, reviewer and evidence, and compute the lowercase SHA-256 digest of the UTF-8 output of `JSON.stringify(["pilot-v1",id,code,name,subaccount,wallet,pilotHolder])` using independently checked values. A normal approval cannot activate this route. The school and holder are displayed separately to the designated tester at checkout. Keep the old route until refunds and settlements are reconciled. Callbacks check the original approval even after the pilot closes. Never put real personal identifiers into fixtures or source control.

## Gates before taking payments

Run the school fees workflow. It checks the staged build against a simulated provider, database and hold function. Verify Neon runtime permissions, overlapping manual payments, real guardian and feature permissions, automatic clearance, notification delivery and downloadable PDF receipts in a separate approved staging school. Confirm the provider’s eligibility decision, field formats, wallet ownership, settlement minimum, dispute and reversal procedures. Complete operational alerting and recovery for missing callbacks before broad rollout. Obtain release review before changing the transport lock. Keep new schools disabled until separately approved. Verify a controlled end-to-end settlement before production rollout.

### School contract coverage

The rollback-only fixture in qa/school-fees/school-contract.sql reproduces the balance view, statement, receipt numbering and hold logic using synthetic records. The browser test renders that statement through the parent portal and downloads its PDF. The family delivery queue is simulated. A verified callback has no signed-in user, so the posting function sets only the tenant context from the locked order and calls the existing family queue for eligible recipients. A single staff notification goes to each active accountant in that school. Full provider refunds reverse original ledger payments and invalidate receipt links. Partial refunds are debit adjustments. The MoMo payment history shows gross, refunded and net amounts in both portals. Only processed refunds applied to the ledger reduce net paid. Review cases remain separate. The disposable build projects applied partial refunds into authorised child statements, individual statements and the accounts console. Original receipts and ledger rows are retained. Check all other legacy consumers, including class exports, gross transaction registers, chart totals and manual reversals before release. The underlying finance view is unchanged. No email, push delivery or wallet settlement is exercised by these tests.

### Mixed rollout and manual reconciliation

The generated Worker checks for the optional schema in the current school database before wrapping statement results. Schools without it retain their existing fee queries. An incomplete installation must be repaired or rolled back. Never silently substitute gross totals when refund reporting fails.

Use Check payment on a pending or expired payment if the callback is missing. A verified late charge or an amount that exceeds the balance after a cash posting goes to review. Reconcile the original reference against the provider and ledger before collecting again. A review case is not a receipt.

### Installation rehearsal

Run the candidate workflow in disposable PostgreSQL first. The tenant installer checks the active school against the expected UUID and database name, verifies required ledger columns and permissions, and rejects existing installations. A fresh installation has no approvals, activations or orders. The workflow tests rollback and rejects inherited runtime writes. Always run the migration inside one transaction with stop-on-error. Roll back on any error. Never drop a populated schema to retry an installation.

### Independent review for a personal pilot

A designation alone cannot activate a pilot. Use three distinct active members of the same school. The parent must have an active student link. The assigned accountant signs in with MFA and checks the masked destination against independently obtained ownership, school authorization and provider eligibility evidence before confirming the specific revision. Only the named system administrator can then enable it. The operator must verify the evidence separately. The application cannot authenticate external documents. Role and link checks run again at activation, reservation and posting. A payment that arrives after loss of eligibility goes to review.

### Separate schema owner

The protected Nipe check verifies the registry and ledger with the deployment login and inspects the database owner's schema capability separately. A pass means the two prerequisites are present. It does not execute DDL, authenticate the owner or authorize a release.

After database release review, the database owner can run provision-namespace.sql inside a transaction with fees.expected_database set locally to the approved isolated database name. This creates an empty namespace with CREATE limited to that namespace for the installer and USAGE for the Worker. Never grant database CREATE to the application. Then use the normal installer transaction with fees.expected_tenant set independently. An occupied or unexpected namespace is rejected. If the second transaction fails, roll it back and have the owner inspect the empty namespace before retrying. Never use CASCADE. A protected check after provisioning flags an existing schema for review.

### Disabled installation for Nipe

The separate protected installation job runs the pinned SQL in a rollback transaction before committing and verifies the disabled state in a fresh session. It never creates an approval, enrols a tester, sets a destination or enables a Worker. The original readiness job is for an unprovisioned database only. After provisioning use the installer checks instead. If a commit outcome is uncertain, inspect the existing namespace before taking action. Do not repeat installation or remove objects automatically.

### MTN beneficiary verification

Each protected check pins the expected tenant code, school name and route kind independently of its secret. Use a separate scoped secret for each school. The live GET, checkout and settlement use the same validator. Compare names in order with Unicode NFC, case and spacing normalization. A hyphen between letters may represent a space. Never reorder, abbreviate or omit names. These comparisons leave the stored identity and approval digest unchanged.

An explicit account type must identify mobile money. If the provider omits the type, require the MTN settlement network and both matching business and registered account names alongside the exact subaccount, wallet, verified and active flags, zero platform share and all currency and mode checks. Any discrepancy blocks the route. Log only field categories.
