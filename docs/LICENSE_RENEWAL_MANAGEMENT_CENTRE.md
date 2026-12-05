# Licence Renewal Management Centre | Controlled development release

**Project:** Edusentia Enterprise Neon Edition. **Scope:** production Master control plane only, with isolated schools untouched. **Status:** development PR, not deployed.

## What this implementation delivers

The authenticated Platform Super Administrator Licensing screen gains a Renewal Management Centre for currently provisioned, active schools. It shows expiring licences, in-app expiry counts, a saved renewal proposal register, and recent admin audit history. Expiry warnings are visible when a user opens Licensing; **no scheduled email/SMS reminder is implemented or claimed**.

The separate operations are:

1. **Save draft:** choose existing plan, academic-term/year label, confirmed beginning and end dates, zero-to-90 grace days and commercial reason. The end date is blank by default, not a fabricated 120-day window. Nipe's current grace value of zero is preserved as the default. A draft does **not** issue a code, charge Paystack or change school data.
2. **Approve exact draft:** requires a protected Platform Super Administrator AAL2 session. Captures immutable coverage dates, plan, grace days and auditor. Approved terms cannot be edited; cancel with an audit reason and prepare a new draft if necessary. Approval never generates a code.
3. **Issue code:** only after approval and only during the final **48 hours before the approved start**. The normal one-time code has a 72-hour expiry and is returned to the authorized administrator exactly once. The SQL RPC binds code issuance to the frozen approved terms and locks the proposal against duplicate code generation. The code must be delivered over a secure private channel.
4. **MFA redemption with server-side date protection:** remains in the school's existing System Administrator Upgrade Plan. The school API rejects a code before its approved coverage start, after its coverage expiry, or with malformed dates, and releases the master claim without updating the tenant licence. Actual activation updates the master and tenant only when the school redeems a valid code within its coverage window. Future-dated licences are **not staged automatically**.
5. **Expiry and history:** in-app 14-day expiry status and protected platform audit records; no outbound messaging or payment automation.

Plan upgrades remain supported by the pre-existing direct authorization route. Same-plan manual renewals are blocked from that route and must use the saved/approved proposal workflow. Paid order authorizations remain under their separately protected payment and Super Admin approvals.

## Nipe International School: owner-approved business terms (not automatically imported)

The application intentionally does **not** insert any school-specific proposal into production through this migration. Once this software release is independently approved, the Platform Super Administrator may create a draft using the already owner-approved values in [Issue #116](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/issues/116):

- School: Nipe International School (\`NIS-000001\`), existing Professional plan.
- Licence period: \`academic_term\`, \`Term 2\`.
- Coverage: **2026-12-18 00:00:00 UTC** to **2027-03-26 23:59:59.999 UTC**. The start overlaps the final day of the existing licence and includes the January school holiday.
- Grace: **0 days** (not the former UI default of 14).
- Business note: owner-approved continuation of existing Professional plan, Paystack live collections disabled.
- No code should be issued outside the agreed December transition window. With the new 48-hour gate, earliest issuance is **2026-12-16 00:00 UTC**, and the school should redeem after the approved Dec 18 start but before the existing Dec 18 expiry.

Existing production master/tenant data is authoritative. Nipe's verified dashboard has 58 active students, 3 active teachers, 5 active authn users and 6 draft reports. The original Supabase edition is not a data source for Neon production.

## Schema, access, security and rollback

- \`database/migrations/0025l_license_renewal_management.sql\` adds **one** master-only \`platform.license_renewal_proposals\` table and four MFA-backed, separately permissioned definer RPCs. Existing school licences and plan prices are not updated. The table allows only SELECT for the Worker runtime; writes require the restricted definer functions.
- **Never run this owner-only migration as \`edusentia_runtime\`.** Deploy Worker now has an owner-installed migration gate. It fails **before any tenant migration or Worker publication** until this schema and grants are verified. The production migration must be separately approved and executed as \`edusentia_owner\`, with valid snapshot/backup and rollback evidence.
- Apply and test on disposable synthetic PostgreSQL 17 via \`.github/workflows/license-renewal-sql-ci.yml\`; Worker Quality Gate and frontend code checks must pass for the exact PR commit.
- Development PR must remain unmerged and is **not** authorization for production schema writes, code release, code issuance, renewal redemption, new school onboarding or live Paystack.
- Do not reset the live Neon branch to revert additive schema. Rollback the app code through the reviewed Cloudflare Workers/Pages deployment procedure; preserve proposal rows and audit history. If a migration fails in a transaction, investigate before retrying.
- Keep \`PAYSTACK_MODE=disabled\`, \`BILLING_CHECKOUT_ENABLED=false\`, \`PAYSTACK_LIVE_APPROVED=false\`, \`PAYSTACK_WEBHOOK_SIGNING_MODE=disabled\`, plan/add-on sales disabled, and \`PAYSTACK_PROD_CODE_RELEASE_APPROVED=false\`.
- Backup and restore evidence, owner approval and runtime security tests must be refreshed before any production deployment. Avoid including student data, credentials, code hashes or raw one-time codes in logs.

## Acceptance criteria

- [ ] Synthetic master PostgreSQL 17 SQL acceptance passes: draft save/update, unauthorized identity rejection, no downgrade, draft/approval no-code, approval immutability, cancellation, early issuance denied, near-window issuance exactly once, audit, ACL.
- [ ] Worker typecheck, unit tests, frontend syntax, client/route policy tests all pass at the same commit.
- [ ] A real Platform Super Administrator verifies mobile/desktop draft and approval UI in a controlled test session.
- [ ] QA validates the exact Nipe Term 2 dates without generating a production code.
- [ ] Nipe current licence and 58 active students remain unchanged; no Paystack orders/prices enabled.
- [ ] Separate owner authorization for one-time production master migration, release window and code-only rollout, with the release variable reset to false after completion.

No automatic renewal, Paystack charge, phone/email message, or school licence update is included in this development change.


## Independent production-release review: actual Worker role correction

The first production master-only migration **0025l** was applied on December 5, 2026 after an explicit user approval. The subsequent code-release preflight found that the real production `worker/src/db.ts` connects via `DATABASE_URL` as **`edusentia_runtime`**. Migration 0025l had granted four renewal RPCs only to the separate **`edusentia_worker_runtime`** role, which is not inherited by the actual runtime account.

Therefore the code **MUST NOT** be deployed based on 0025l alone. The additive **0025m_license_renewal_runtime_grants.sql** makes only these changes in the production master: grants `SELECT` on renewal proposals and `EXECUTE` for exactly four MFA-checked SECURITY DEFINER renewal RPCs to `edusentia_runtime`, and inserts its schema-migration marker. It does not grant raw write privileges, create or redeem codes, change any school licence or tenant data, or enable Paystack. Existing `edusentia_worker_runtime` ACLs remain unchanged.

**0025m requires its own explicit owner approval and separate production owner-mode installation.** The production deployment gate now refuses deployment until both 0025l and 0025m exist and all actual `edusentia_runtime` rights pass least-privilege checks. The synthetic PostgreSQL acceptance now uses both roles, tests real Worker runtime role SELECT and four RPC EXECUTE grants, and rejects broad table writes.

Do **not** modify the already-applied 0025l history, elevate runtime to CREATE on platform, rotate Neon credentials, merge PR #118 or enable Paystack to sidestep this gate. Follow the existing pre-migration snapshot and backup verification procedure for separately approved 0025m.
