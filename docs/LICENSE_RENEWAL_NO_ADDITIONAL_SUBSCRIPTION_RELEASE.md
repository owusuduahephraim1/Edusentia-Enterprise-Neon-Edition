# No-additional-subscription release path for Edusentia Licence Renewal Centre

**Status:** Controlled operational handoff, not authorization to deploy or activate a licence. This route uses only GitHub Actions, GitHub CLI, the existing Neon project and Cloudflare's own Wrangler CLI. **No paid browsing agent or added subscription is required.** Public-repository GitHub-hosted Actions are free; Cloudflare Workers/Pages has a free tier with usage limits, while the project's existing hosting, R2 and Neon account charges (if any) still apply.

**Release source:** GitHub PR #118, branch `feat/license-renewal-management-centre`. Verify the PR's exact HEAD and all 13 checks at execution time; `f3723c708c4c01102fc963327f6855e775de1c40` was the tested SHA at this writing. Production master has owner-installed migrations 0025l and 0025m. `PAYSTACK_PROD_CODE_RELEASE_APPROVED` must be false except the bounded release window. **Do not issue the school's Term 2 authorization code.**

## Safest free-tool procedure (authorized operator)

Use **Cloudflare dashboard and/or locally installed Node.js + Wrangler**, plus the existing **public GitHub repository's Actions**. Authentication happens directly in the providers; do not share passwords or Neon URL values in ChatGPT, source control, screenshots, workflow dispatch inputs or logs. Do not substitute a new free hosting provider for the existing Cloudflare account.

### A. Prepare locally and inspect (no live changes)

From a trusted terminal with Node.js installed:

```powershell
git clone https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition.git
cd Edusentia-Enterprise-Neon-Edition
git fetch origin pull/118/head:review-renewal-118
git switch review-renewal-118
npm ci
npm run check:worker
cd worker
npx wrangler login
npx wrangler whoami
npx wrangler secret list --env staging --format json
```

Do not print secrets, or run production commands during staging. Always confirm the Cloudflare account and Worker identity shown by `wrangler whoami`. The staging Worker name is based on the Wrangler `--env staging` configuration, currently `edusentia-enterprise-neon-api-staging`.

### B. Isolated staging first

1. Confirm the **separate, synthetic staging Neon branch** is approved, has `edusentia` as its master database, migrations 0025l and 0025m, and an already-created nonprivileged `edusentia_worker_login` that inherits only `edusentia_worker_runtime`. Its connection hostname must correspond to the staging Worker's existing `DATABASE_URL`. Do not use the live Nipe tenant as a QA source.
2. Copy the restricted **staging** connection string directly from your Neon dashboard, with username `edusentia_worker_login`, database `edusentia` and `sslmode=require`. Enter it **only** into the Cloudflare encrypted secret prompt. The exact secret name is `LICENSE_RENEWAL_DATABASE_URL`.
3. To create a *staged* secret version **without immediately deploying** it, from the `worker` directory run:

```powershell
npx wrangler versions secret put LICENSE_RENEWAL_DATABASE_URL --env staging
npx wrangler deploy --env staging --dry-run --experimental-provision=false --experimental-auto-create=false
```

Cloudflare documents that ordinary `wrangler secret put` immediately deploys a Worker. The `wrangler versions secret put` variant creates an inactive version, which permits a deliberate deployment window. Verify the staging binding is present in the version you intend to activate, then deploy only to staging.

4. Deploy the **reviewed PR code to staging only**, preserving its existing Worker variables, staging `DATABASE_URL`, staging R2 and session credentials. Validate an authenticated synthetic Platform Super Admin **AAL2** session: GET proposals, save/edit draft, approve, reject premature code issuance, cancel, record audit and reject a school-level administrator. All test identities must be synthetic. Confirm no staging billing charge or production tenant data mutation.
5. If staging fails, restore the previous staging Worker version; **do not switch the primary `DATABASE_URL`, bypass the restricted role check, or grant broad legacy table access**.

### C. Controlled production secret and release

Only after B passes:

1. Verify backup/snapshot, both master migrations, Nipe Professional Term 1 licence, existing 58 active students, 3 teachers, 5 users and 6 draft reports. Ensure `PAYSTACK_MODE=disabled`, `BILLING_CHECKOUT_ENABLED=false`, `PAYSTACK_LIVE_APPROVED=false`, zero enabled price catalogue rows and zero outstanding activation codes.
2. In Cloudflare, use the existing production Worker `edusentia-enterprise-neon-api`. Copy **only** the restricted **production master** URL from Neon directly into the secure prompt. It must use `edusentia_worker_login` and correspond to the existing production branch and master. Preserve the existing `DATABASE_URL` and `PROVISIONER_DATABASE_URL` secrets. Create a staged secret version, not an uncontrolled immediate deploy:

```powershell
npx wrangler versions secret put LICENSE_RENEWAL_DATABASE_URL
npx wrangler secret list --format json
```

3. Confirm the **active production deployment** contains this binding before merging. Creating an inactive Worker version alone does not guarantee the running Worker has it. Use the Cloudflare Versions & Deployments interface for an explicitly controlled secret-only version rollout if required. Recheck old Worker health, authorization rejection and R2 access. The existing GitHub deploy gate refuses publication if its binding-name checks fail.
4. At the approved release moment, enable **only** GitHub's existing protected repository variable `PAYSTACK_PROD_CODE_RELEASE_APPROVED=true`. This is an approval for the *code release gate*, **not** approval to enable live Paystack. Keep all billing switches false.
5. Change PR #118 from draft to ready and merge **only the reviewed exact HEAD** with passing CI. The repository's existing GitHub Actions then deploys the Worker and relevant Pages assets. Verify both deploy checks, Worker live health, anonymous 401 protection, Master/tenant Neon readbacks and authenticated Platform Admin Renewal Centre read-only opening.
6. Immediately reset `PAYSTACK_PROD_CODE_RELEASE_APPROVED=false`, even if the deployment failed. Independently verify the actual GitHub Actions variable afterward.
7. Perform authenticated production test without issuing or redeeming a real one-time renewal code. Creating any production proposal is a separate explicitly approved business operation. Keep Nipe's live Term 1 plan, entitlement, students, teachers, reports, and disabled Paystack unchanged.

### D. Fail-closed rules and rollback

- If the restricted secret is missing, credentials cannot be authenticated, the staging AAL2 test fails, role ACLs differ, or CI is not green: **do not merge/deploy**.
- If production health or permissions regress: roll back Worker/Pages to the previously known-good version using the official Cloudflare deployment rollback. Do not reset the Neon master or remove 0025l/0025m, which are additive, audited migrations.
- Do not publish raw credential values, issue or activate a Nipe code early, turn on Paystack, change tenant records or rotate the existing legacy service credential.
- Whole-Worker migration away from privileged `edusentia_runtime` remains separate GitHub Issue #119.

**Reference:** `docs/LICENSE_RENEWAL_MANAGEMENT_CENTRE.md` is the full technical release runbook. This document provides a no-extra-subscription operational path using free provider tools. Existing provider resource usage may still be billable if free allowances are exceeded.
