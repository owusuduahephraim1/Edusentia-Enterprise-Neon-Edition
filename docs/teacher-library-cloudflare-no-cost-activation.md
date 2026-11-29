# Teacher Library: Cloudflare R2 Already Activated, No-Additional-Cost Setup

**Account fact supplied by the owner (29 November 2026):** Cloudflare R2 is already activated. Do not request TinyFish top-ups or activation of another R2 subscription.

## Verified state

- GitHub Actions can perform PostgreSQL, Wrangler-local R2, Worker dry-run and Chromium/PDF checks without Cloudflare credentials, TinyFish or new cloud services.
- Credential-free public Cloudflare discovery ran in PR CI. It observed **HTTP 404** on both the planned staging Worker's health and context endpoints, and the planned staging Pages site was unreachable at the time checked.
- That public probe does **not** reveal whether the dedicated private R2 bucket exists, because R2 is not publicly browsable. The owner's statement that R2 is activated does not prove the staging bucket has been created.
- The linked Neon organization is on the **Scale** usage-based plan. Its existing validation branches are production-derived and contain school data. Do not create another paid project or expose cloned school data to the Internet.

## Stage 1. Read-only Cloudflare account inventory, using existing activated R2

The branch contains a dedicated workflow at:

  .github/workflows/teacher-library-cloudflare-inventory.yml

This is **read-only**, cannot provision resources, and cannot deploy the Worker or Pages. It checks:

1. R2 bucket name edusentia-teacher-library-staging, using official Wrangler bucket info.
2. Pages project edusentia-library-staging, whose production branch must be teacher-library-staging.
3. Worker script edusentia-enterprise-neon-api-staging, using Cloudflare's read-only API.

To permit this nonproduction workflow, in the GitHub repository's **Settings > Environments > teacher-library-staging**:

- Enable required reviewers for the protected environment where supported.
- Add **environment secret** TEACHER_STAGING_CF_API_TOKEN (Cloudflare API token scoped to the staging account/resources, with read and later deploy permissions as needed).
- Add **environment secret** TEACHER_STAGING_CF_ACCOUNT_ID (Cloudflare account identifier).
- In **Settings > Secrets and variables > Actions > Variables**, set TEACHER_STAGING_INVENTORY_PR_ENABLED=true only during the authorized staging resource inspection window.
- Push a change to the inventory workflow, staging Pages verifier, or Worker Wrangler config on the same-repository feature PR to trigger it, then review its GitHub Actions summary. Turn the variable back to false when finished. Once this workflow exists on the default branch, workflow_dispatch also supports explicit read-only execution.

**Never paste tokens, connection URLs, passwords or session secrets into chat, PR comments or repository source files.** With no direct Cloudflare account tool connected, this GitHub-hosted protected workflow is the supported verification route.

For manual confirmation using your Cloudflare login (read-only):

    npx wrangler whoami
    npx wrangler r2 bucket list
    npx wrangler pages project list

Commands for listing do not create resources. If the staging bucket or Pages project is missing, verify available plan quotas first and create it in the correct Cloudflare account, not by reusing production resources. Creating resources, storing objects and running Workers can consume paid usage beyond applicable allowances, so **do not claim guaranteed zero cost** without account-level checks.

## Stage 2. Safe synthetic-only Neon is a separate gate

A public staging Worker must use a clean independent Neon backend with only:

- The synthetic QA school/tenant and an isolated database named edusentia_qa_000001.
- Synthetic staff logins with @example.test or @example.invalid addresses.
- No production pupil, enrollment, parent, staff profile or historic login records.
- The full authorized schema and migrations 0089, 0090, 0091, verified read-only.

The old validation Neon host ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech is now **explicitly forbidden** by scripts/verify-teacher-staging-config.mjs. Production and legacy hosts are forbidden too. A separate approved QA host must be set in the GitHub variable TEACHER_STAGING_NEON_HOST. Manual workflow inputs cannot override the approved host. The data verifier also refuses ordinary, non-QA tenant database names.

Do not create a new Scale-plan Neon project/branch or remove production-derived records without prior cost and data-retention assessment. Credential-free PostgreSQL 17 CI remains the no-additional-cost fallback while this gate is unresolved.

## Stage 3. Protected GitHub Actions staging release

Only after account inventory confirms separate staging Cloudflare resources and the clean Neon environment passes privacy checks, configure additional **environment secrets**:

- TEACHER_STAGING_ADMIN_NEON_URL, a direct, maintenance-role connection to the clean QA master.
- TEACHER_STAGING_WORKER_NEON_URL, the separate restricted staging Worker connection.
- TEACHER_STAGING_SESSION_PEPPER, a new random secret at least 32 characters, distinct from production.
- TEACHER_STAGING_QA_TEACHER_EMAIL, an assigned synthetic teacher account ending in @example.test or @example.invalid.
- TEACHER_STAGING_QA_TEACHER_PASSWORD, the synthetic QA teacher password (12+ characters, never a real staff password).

Set repository variable TEACHER_STAGING_QA_TENANT_CODE to the synthetic QA school's code (for example QA_SCHOOL), and do not reuse a real school's code. The protected staging workflow now runs scripts/teacher-library-staging-authenticated-smoke.mjs after deploying the QA Worker and Pages. It uses Cloudflare's official dummy Turnstile token, checks the QA teacher session cookie, assigned class/subject context, and verifies that a teacher cannot change Principal-only settings; it logs out afterward. Real Principal sign-off and PDF appearance still require acceptance testing.

Set repository variables TEACHER_STAGING_NEON_HOST and TEACHER_STAGING_TENANT_DB=edusentia_qa_000001, and opt in with TEACHER_STAGING_PR_ENABLED=true only for reviewed runs. The protected .github/workflows/teacher-library-staging.yml validates the database and private storage, deploys via official Wrangler with **automatic provisioning disabled**, and verifies that the published staging Pages configuration points only to the staging Worker.

After QA, disable staging PR opt-in variables. Keep AI and scheduled tasks disabled in staging. Then perform authenticated teacher/principal acceptance, a real production backup recovery rehearsal, and the controlled production rollout described in teacher-library-production-go-live.md.

## Explicit release stop conditions

No synthetic-only independent Neon backend; no authorized Cloudflare environment secrets; private bucket/Pages project absent; potential extra charges not reviewed; real production backup not verified; staging teacher/principal workflows not accepted: **NO PRODUCTION MERGE OR DEPLOYMENT**.

GitHub PR #55 must remain in draft until the unresolved gates are independently verified and authorized.
