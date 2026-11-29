# Teacher Library: Cloudflare staging release runbook

**Scope:** nonproduction staging deployment only. This is not production-release approval and does not merge draft PR #55. For the ordered go-live, actual backup, school UAT and rollback controls, see [Teacher Library production go-live checklist](teacher-library-production-go-live.md).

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
| Neon | Clean synthetic-only independent project/branch, **never** the copied-data validation branch | Default/main branch |
| Database login | `edusentia_worker_login` | Production Worker login |
| Database verification role | `edusentia_runtime` on staging | Not used |
| Cookie | `__Host-edusentia_staging_session` | `__Host-edusentia_session` |
| AI and background jobs | Disabled, no cron | Unchanged |

Use `wrangler deploy --env staging` only. Plain `wrangler deploy` targets production and must not be used for this test.

## Prepare GitHub and Cloudflare

1. **Provision a synthetic-data-only staging database before deploying publicly.** The current private migration-validation branch `validation/teacher-library-20261129` (`br-lingering-snow-b5xign77`) is **not public-staging safe**. It contains copies of live tenant databases, student records, and login accounts. Keep it limited to isolated internal SQL tests. Prefer a separate, clean Neon staging project provisioned from schema/migrations with only `QA_` schools, `@example.test` or `@example.invalid` synthetic accounts, and no student records; never attach a public Worker to an unsanitized production clone.
   **Connection allowlist:** The existing private validation branch's direct hostname `ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech` is pinned for database-level rehearsal. Its host approval alone **does not** pass the synthetic-data release gate. Current production host `ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech` and legacy parity host are explicitly denied. When a clean staging database is created, verify its branch/project ownership and update the approved-host constant and tests before deployment.
2. Provision a **private** Cloudflare R2 bucket named `edusentia-teacher-library-staging`. The workflow verifies its existence but does not create or delete buckets.
3. In repository Settings → Environments, configure `teacher-library-staging` and **required reviewers**. Store these environment secrets:
   - `TEACHER_STAGING_CF_API_TOKEN`, a Cloudflare API token limited to the required staging resources where available
   - `TEACHER_STAGING_CF_ACCOUNT_ID`, the Cloudflare account identifier
   - `TEACHER_STAGING_ADMIN_NEON_URL`, direct branch master URL for role `edusentia_runtime`, used **only** by read-only schema verification
   - `TEACHER_STAGING_WORKER_NEON_URL`, direct branch master URL for restricted role `edusentia_worker_login`, used **only** by the staging Worker
   - `TEACHER_STAGING_SESSION_PEPPER`, a newly generated 32-character-or-longer secret distinct from production
4. For a **premerge PR staging run**, set repository Actions variables `TEACHER_STAGING_PR_ENABLED=true`, `TEACHER_STAGING_NEON_HOST` to the direct branch host (no credentials), and `TEACHER_STAGING_TENANT_DB=edusentia_qa_000001` after creating that **synthetic-only** tenant. Disable the opt-in flag again after QA.
5. The Worker assumes a dedicated staging web UI origin of `https://edusentia-library-staging.pages.dev`. This Pages project is **not** created by the workflow. Verify or adjust the origin before authenticated browser testing.

## How to run

**Before merging:** GitHub's manual `workflow_dispatch` is unavailable for new workflow files not yet on the default branch. The staging job can instead run from the exact same-repository PR branch only when the `TEACHER_STAGING_PR_ENABLED` variable is `true`. Configure the protected environment, then push a new PR commit. Never use `pull_request_target` to expose environment secrets.

**After the workflow is on the default branch:** In GitHub Actions, run **Teacher Library staging (gated, nonproduction)**. Confirm nonproduction, specify the staging direct Neon hostname and isolated tenant database. Do **not** use the production `deploy-worker.yml` workflow for this purpose.

## Automated release gates

The job checks credential roles and the expected direct staging host; it refuses production/pooled endpoints, an unrecognized school database, production R2 bucket reuse, inherited production cookie, AI binding or active cron schedules.

Before deployment, it validates all three Teacher Library migrations, RLS and restricted Worker RPC grants in an isolated tenant database using read-only SQL. It also runs `scripts/verify-teacher-staging-data.mjs`, which fails on extra tenant databases, non-QA school registries, prior registrations, non-synthetic email addresses, either legacy or public student records, and non-synthetic profile names. This check will deliberately **fail on the current private validation branch**. Passing is necessary but does not replace manual review of all staging data for personal information.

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

- [ ] A clean synthetic-data staging project/branch created, validated against the new data-safety gate, and confirmed not to contain copied school records
- [ ] Protected environment secrets configured, reviewer approval enabled and staging-only Neon Worker role verified
- [ ] The actual remote staging workflow executes successfully
- [ ] Real staging teacher-to-principal journey tested with an authenticated session
- [ ] Extracted scheme weeks, timetable scheduling, export quality and resource upload checked on a real staging browser
- [x] Paid Cloudflare AI inference is excluded from the release; AI defaults OFF and no AI billing is required
- [x] Minimal independent synthetic school provisioning and synthetic PostgreSQL backup/restore rehearsal passed in GitHub Actions
- [ ] Full live tenant-template provisioning and an authorized real backup recovery rehearsal accepted
- [ ] Staging PR opt-in variable disabled again

**Status:** The workflow and tests are prepared in PR #55. No claim of a successful remote Cloudflare staging deployment is made until the protected GitHub Actions job runs and passes.
