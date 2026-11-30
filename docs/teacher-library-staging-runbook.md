# Teacher Library: Cloudflare staging release runbook

**Scope:** nonproduction staging deployment only. This is not production-release approval and does not merge draft PR #55. For the ordered go-live, actual backup, school UAT and rollback controls, see [Teacher Library production go-live checklist](teacher-library-production-go-live.md).

**Cloudflare R2 is already activated** according to the account owner. Use the [activated-R2, no-additional-cost staging checklist](teacher-library-cloudflare-no-cost-activation.md). Do not seek another R2 subscription, create billable resources automatically or use TinyFish.

## No-cost validation without TinyFish or Cloudflare account tokens

**The recommended first route is the existing pull-request validation workflow**, not a remote staging deployment. The workflow has a credential-free, local Cloudflare integration test:

```bash
npm install --ignore-scripts
node scripts/teacher-library-free-local-smoke.mjs
```

This command checks the **actual Cloudflare Wrangler R2 emulator** with a synthetic text object: put, get, byte comparison, delete and negative retrieval. The local R2 state is removed when the test finishes. The existing Worker mock HTTP tests cover authentication, uploads and cross-school restrictions, while separate `wrangler deploy --dry-run` checks build both Worker configurations. Real browser smoke tests also generate actual A4 PDFs against synthetic records. No networked Neon or Cloudflare account is used by the R2 emulator test.

GitHub Actions executes this command automatically on the Teacher Library PR. It needs **no TinyFish credits, Cloudflare API token, credit card, existing R2 bucket, or live Neon credentials**. It uses standard GitHub-hosted runners, which GitHub offers without Actions-minute charges for public repositories. Private repositories use the account's included Actions quota. These checks are **not a live public Worker deployment** and do not prove database-backed authenticated uploads or Principal sign-off.

The GitHub repository already has a production-oriented Worker deployment workflow, but **do not run it** for Teacher Library staging. A future remote preview can be deployed directly using Wrangler with a separately scoped Cloudflare API token stored in protected GitHub Actions secrets, after a synthetic-only Neon staging environment has passed the data-safety gates. No TinyFish browser automation is required for that route.

## Free PostgreSQL integration, without a Neon project or real credentials

The PR CI also runs the dedicated job **Real PostgreSQL Teacher Library RPCs (synthetic data only)**. It provisions an ephemeral `postgres:17-alpine` service **inside GitHub Actions**, installs the minimal QA fixture from `tests/fixtures/teacher-library-postgres-base.sql`, and applies the unmodified Teacher Library migrations `0089`, `0090`, and `0091`.

It then runs `tests/fixtures/teacher-library-postgres-rpc-test.sql` against real PostgreSQL. The assertions cover default-off leadership approval, teacher assignment ACLs, tenant identity mismatch, scheme registration, confirmed weekly curriculum, dated lesson drafts, submit/review authorization, resource metadata/authorized access, resource archive, lesson archive, audit events, and AI disabled by default.

Unlike the existing private Neon branch, this short-lived database contains **only synthetic school and staff records**, never copied pupil records or production credentials. The GitHub runner and its PostgreSQL container are discarded after CI completes. This is a real Postgres database/RPC integration test, **not** a published Worker, real Cloudflare R2 test, or an authenticated session through an external Neon HTTP endpoint.

To rerun this on the existing public repository, push a PR commit touching `tests/**` or the Teacher Library CI workflow. CI runs this job automatically. No secrets, credit card, paid browser service, or user action are required.

**Standing deployment policy:** Use **GitHub Actions** for validations, packaging and deployment orchestration; use **Cloudflare Wrangler** for Worker and R2 operations. **Do not use TinyFish** for this project. Keep automatic CI completely credential-free. Use a separately approved, protected GitHub Actions environment if remote Cloudflare deployment becomes necessary.

**Budget safeguard:** Even though Cloudflare and Neon publish free allowances, do not assume an account has free-tier billing status. Cloudflare says R2 subscription activation may require a billing profile/payment method. Do not activate new paid subscriptions, create billable resources, enable paid AI inference or deploy an internet-accessible staging Worker without verifying that no additional charges will be incurred and the required permissions are in place.

## Isolation

| Component | Staging | Production |
| --- | --- | --- |
| Worker | `edusentia-enterprise-neon-api-staging` | `edusentia-enterprise-neon-api` |
| R2 bucket | `edusentia-teacher-library-staging` | `edusentia-enterprise-neon` |
| Web frontend | `edusentia-library-staging.pages.dev` (existing project) | Live GitHub Pages / production app domain |
| Neon | A new **schema-only** QA branch in the existing Neon project, with freshly provisioned QA-only records, never a copied-data branch | Default/main branch |
| Database login | `edusentia_worker_login` | Production Worker login |
| Database verification role | `edusentia_runtime` on staging | Not used |
| Cookie | `__Host-edusentia_staging_session` | `__Host-edusentia_session` |
| AI and background jobs | Disabled, no cron | Unchanged |
| Turnstile | Official synthetic test sitekey/secret | Existing real production keys |

Use `wrangler deploy --env staging` only. Plain `wrangler deploy` targets production and must not be used for this test.

## Prepare GitHub and Cloudflare

1. **Use a schema-only branch of the existing Edusentia Neon project for synthetic staging, not another Neon project.** In the Neon Console open the current `Edusentia-Enterprise-Neon-Edition` project, choose **Branches → New branch**, select parent `main`, and choose **Schema only**, not Current data or Past data. Use a distinctive `qa/teacher-library-schema-only-*` name and a short expiry appropriate to QA. Do not use the ordinary Neon connector `create_branch` operation for this: its current interface creates a `parent-data` clone by default and does not expose schema-only creation. Schema-only copies definitions, including old database *names* and roles, but no rows; rotate/restrict staging passwords and create **only synthetic** QA school and teacher records (`QA_` tenant, `@example.test` or `@example.invalid` emails) before exposing a Worker. The existing private `validation/teacher-library-20261129` branch (`br-lingering-snow-b5xign77`) remains **forbidden** because it contains copied real school data. The current organization is on the usage-based Scale plan with 21 project branches at the last check, beneath the published 25 included branch slots; additional compute, storage or transfer usage can still incur charges. Never claim zero cost without verifying the account's actual usage.
   **Connection denylist:** The existing private validation branch's direct hostname `ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech` is now **explicitly forbidden for public staging**, as are current production host `ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech` and the legacy parity host. Once an independently synthetic-only QA environment is verified, set its exact direct Neon host in the GitHub Actions variable `TEACHER_STAGING_NEON_HOST`. A manual workflow input cannot override that approved host. Only `edusentia_qa_######` tenant databases pass staging preflight. Aggregate-only scanning of all allowed databases remains mandatory.
2. Cloudflare R2 is **already activated**. Verify whether a **separate private staging bucket** named `edusentia-teacher-library-staging` exists in that activated account. Use the protected read-only GitHub Actions workflow `teacher-library-cloudflare-inventory.yml`, or the Wrangler `r2 bucket list` command after authenticated login. Creating this bucket is **not** automatic and requires verifying available free usage allowance and avoiding extra charges. The staging Worker must never bind to the production bucket.
3. In repository Settings → Environments, configure `teacher-library-staging` and **required reviewers**. Store these environment secrets:
   - `TEACHER_STAGING_CF_API_TOKEN`, a Cloudflare API token limited to the required staging resources where available
   - `TEACHER_STAGING_CF_ACCOUNT_ID`, the Cloudflare account identifier
   - `TEACHER_STAGING_ADMIN_NEON_URL`, direct branch master URL for role `edusentia_runtime`, used **only** by read-only schema verification
   - `TEACHER_STAGING_WORKER_NEON_URL`, direct branch master URL for restricted role `edusentia_worker_login`, used **only** by the staging Worker
   - `TEACHER_STAGING_SESSION_PEPPER`, a newly generated 32-character-or-longer secret distinct from production
   - `TEACHER_STAGING_QA_TEACHER_EMAIL` and `TEACHER_STAGING_QA_TEACHER_PASSWORD`, for a **synthetic, assigned** QA teacher only; do not use real school staff credentials
4. For a **premerge PR staging run**, set repository Actions variables `TEACHER_STAGING_PR_ENABLED=true`, `TEACHER_STAGING_NEON_HOST` to the approved clean QA direct branch host (no credentials), `TEACHER_STAGING_TENANT_DB=edusentia_qa_000001`, and `TEACHER_STAGING_QA_TENANT_CODE` to the synthetic QA school's code after creating that **synthetic-only** tenant. Disable the opt-in flag again after QA.
5. The Worker assumes an existing dedicated staging Pages project named `edusentia-library-staging`, served at `https://edusentia-library-staging.pages.dev`, with **production branch `teacher-library-staging`**. The workflow will **never auto-create** this project. It uses a read-only Cloudflare Pages API check and fails closed if the project name, branch, or subdomain does not match. Once Worker, synthetic-data privacy and remote R2 checks pass, it deploys the staged frontend using official `wrangler pages deploy frontend --project-name edusentia-library-staging --branch teacher-library-staging`, and verifies that the published `config.js` exactly matches the committed file. The separate frontend hostname is hard-bound to the staging Worker and cannot fall back to the production API.
6. The staged frontend uses Cloudflare's official `1x00000000000000000000AA` test sitekey, while only `worker/wrangler.jsonc` `env.staging.vars` has `TURNSTILE_TEST_MODE=true`; production retains its original real Turnstile key and secret. Staging accounts **must be synthetic only**. The staging Cloudflare API token must have only the required permissions for staging Worker, staging R2 and staging Pages project operations.

## How to run

**Before merging:** GitHub's manual `workflow_dispatch` is unavailable for new workflow files not yet on the default branch. The staging job can instead run from the exact same-repository PR branch only when the `TEACHER_STAGING_PR_ENABLED` variable is `true`. Configure the protected environment, then push a new PR commit. Never use `pull_request_target` to expose environment secrets.

**After the workflow is on the default branch:** In GitHub Actions, run **Teacher Library staging (gated, nonproduction)**. Confirm nonproduction, specify the staging direct Neon hostname and isolated tenant database. Do **not** use the production `deploy-worker.yml` workflow for this purpose.

## Credential-free and protected account inventory

The repository now executes `scripts/teacher-library-staging-public-probe.mjs` in public PR CI, without credentials. It checks the intended staging Worker health and anonymous 401 response, and compares the published Pages `config.js` byte-for-byte to the commit. As of the first check, the staging Worker returned HTTP 404 and the Pages site could not be reached. That means **no online staging release has been verified**; it does not establish whether the private R2 bucket exists.

The separate `.github/workflows/teacher-library-cloudflare-inventory.yml` is a **protected, opt-in, read-only** job for checking existing staging R2, Worker and Pages resources with the Cloudflare token held in GitHub's `teacher-library-staging` environment. It can be run before a clean Neon database is ready, and **performs no deployment or creation**. See the activated-R2 checklist for environment names and opt-in instructions.

Wrangler now runs with automatic resource creation/provisioning disabled for production, staging and dry-run checks. The standard GitHub Actions database and browser validation remains free of networked Neon or Cloudflare credentials.

## Automated release gates

The job checks credential roles and the expected direct staging host; it refuses production/pooled endpoints, an unrecognized school database, production R2 bucket reuse, inherited production cookie, AI binding or active cron schedules.

Before deployment, it validates all three Teacher Library migrations, RLS and restricted Worker RPC grants in an isolated tenant database using read-only SQL. `scripts/verify-teacher-staging-data.mjs` also examines **every inherited `edusentia_*` database**, including the tenant-template database: it refuses deployment unless each has zero rows in every user table/materialized view, no foreign tables and no large objects. A schema-only branch may retain the old school database names **only** when each of those inherited databases is proven empty. It additionally refuses non-QA master school tenants, prior registrations, non-synthetic login identities, real pupil records, and non-QA profiles in the selected `edusentia_qa_######` tenant database. The existing private, copied-data validation branch fails these guards. This is read-only checking; passing is necessary but does not replace manual privacy and access review.

After deploying with `--env staging` and a file of staging-only secrets, it checks:

- Staging HTTP `/api/health` shows accessible database and R2 binding.
- Unauthenticated Teacher Library context and file endpoints reject requests with HTTP 401.
- A cross-origin action fails with HTTP 403, and an allowed origin without a session fails with HTTP 401.
- A synthetic file is put, retrieved and byte-compared in the **remote staging R2 bucket**, then deleted with cleanup on failure.

These checks do not prove a full logged-in upload or principal approval workflow. Human-reviewed staging sign-in, PDF verification and any paid AI inference still require a separate QA pass.

## Browser testing

Pull-request CI installs pinned Chromium via Playwright 1.65.1 and runs `scripts/teacher-library-browser-smoke.mjs`. It renders the real UI and PDF writer with **synthetic data**, checking the disabled teacher notice, mobile tabs, weekly plans, resource section, principal controls and A4 PDF output. It never handles real pupil records.

## Production Worker and Pages release-order protections

The production Worker GitHub Actions workflow now requires that all isolated-ready school databases pass Teacher Library migration, RLS and restricted RPC verification **before** the Worker is deployed. It verifies that the existing Worker and private R2 bucket exist without creating potentially billable resources. It also verifies that the deployed Teacher Library API responds with HTTP 401 to anonymous context requests.

The production GitHub Pages workflow defers backend-changing pushes until the Worker workflow completes successfully. For a release containing the Teacher Library feature, it independently checks all active tenant schemas and the deployed Worker route before publishing the public interface. A passing local PDF test or synthetic R2 test must never bypass these safeguards.

The **real PostgreSQL 17** GitHub Actions job now additionally covers independent plans for two class/subject combinations, creation of a second school database with the feature OFF, and backup/restore of synthetic lesson and audit records. These tests require no paid browser automation or Cloudflare account secrets.

## Remaining production exit gates

- [ ] A **schema-only** branch created in the existing Neon project through the Console, verified to have no copied school records, with a separate synthetic QA tenant and restricted login roles
- [ ] Protected environment secrets configured, reviewer approval enabled and staging-only Neon Worker role verified
- [ ] The actual remote staging workflow executes successfully (Worker, private R2 and pre-existing Cloudflare Pages)
- [ ] Published staging Pages `config.js` matches the committed version and points exclusively to the staging API
- [ ] Real staging teacher-to-principal journey tested with an authenticated session
- [ ] Extracted scheme weeks, timetable scheduling, export quality and resource upload checked on a real staging browser
- [x] Paid Cloudflare AI inference is excluded from the release; AI defaults OFF and no AI billing is required
- [x] Minimal independent synthetic school provisioning and synthetic PostgreSQL backup/restore rehearsal passed in GitHub Actions
- [ ] Full live tenant-template provisioning and an authorized real backup recovery rehearsal accepted
- [ ] Staging PR opt-in variable disabled again

**Status:** The workflow and tests are prepared in PR #55. No claim of a successful remote Cloudflare staging deployment is made until the protected GitHub Actions job runs and passes.

### Production secret preservation improvement

The production Worker workflow now checks the **names and types** of existing Cloudflare secret bindings, including database, session, Turnstile and backup encryption/signing secrets. It deliberately does not rotate Neon wrapper-role passwords or issue repeated `wrangler secret put` commands as part of a routine feature deploy. Cloudflare documents that each `secret put` immediately deploys a new version, which could cause interim service interruption. Missing required secrets abort the release; first-time credential provisioning and planned credential rotation require their own reviewed maintenance process.
