# Edusentia Enterprise Neon Edition: Project Agent Guidelines

## Teacher Planning Library: feature-first scope

- This is an **additional educational workspace in the existing Edusentia Enterprise Neon Edition**, **not** a new subscription, billing, plan-upgrade, payment, or separate school product.
- Reuse the **existing** Neon tenant databases, existing Cloudflare R2 account/bucket infrastructure, existing Cloudflare Worker, and existing GitHub Pages/PWA. A second Cloudflare account or new paid project is **not required to implement the feature**.
- Prioritize and validate the actual teacher journey: assigned class/subject/term selection, scheme PDF upload and weekly verification, timetable-aware daily/period plans, JPG/PNG template mapping, editable A4 PDF generation, optional AI suggestions, Principal review, teacher resources, audit and archive.
- Keep **AI-assisted generation clearly distinct** from the deterministic lesson generator. AI is optional and disabled by default, and must not create new subscription or licensing infrastructure. Real inference usage is subject to the existing provider's allowances; do not claim unlimited free AI.
- Do not treat optional Cloudflare inventory diagnostics or extra public staging resources as a substitute for finishing the module. Separate cloud staging is a deployment assurance option, **not a product feature**. Retain secure backups and cross-tenant/role tests before any live release.
- Only mark the feature production-ready when the branch is integrated, migrations are installed in approved Neon school databases, Worker/PWA are deployed, and a controlled pilot teacher/Principal flow is verified. Green synthetic CI alone does not mean production is enabled.

## Teacher Library: standing deployment and budget rules

- **Use GitHub Actions** to build, validate, and orchestrate releases.
- **Use official Cloudflare Wrangler CLI** commands to build and deploy Cloudflare Workers and operate Cloudflare R2.
- **Never use TinyFish for this project's automation.** No paid browser automation, credits, wallet top-ups, or browser-provider dependence.
- Preserve the production Worker and production R2 bucket. Teacher Library remains **draft PR #55** until independent QA and explicit production-release approval.
- Prefer the repo's free public GitHub Actions validation:
  - `tests/fixtures/teacher-library-postgres-base.sql` and `teacher-library-postgres-rpc-test.sql` against disposable PostgreSQL 17
  - `scripts/teacher-library-free-local-smoke.mjs` for Cloudflare's local R2 emulator
  - existing Worker HTTP regression tests and Chromium A4 PDF smoke tests
  - `wrangler deploy --dry-run` for Worker and staging environment bundles
- Never expose the existing copied Neon validation branch to a public Worker. It contains cloned school data. An internet-accessible staging environment must have a separately verified **synthetic-data-only** Neon backend.
- Keep feature enablement disabled by default for teachers. Optional AI suggestions remain independently leadership-opt-in and off in free staging.
- All remotely deployed Cloudflare environments must use **protected GitHub Actions environment secrets**, separate staging targets and restricted credentials. Do not put passwords, tokens, session peppers or connection URLs with passwords into commits, logs or artifacts.
- A Cloudflare/Neon **free allowance is not proof an account has no billing obligation**. Do not activate metered services or create potentially billable resources without verifying free eligibility first. Do not ask the user to buy TinyFish credits.
- Use the Supabase reference implementation **read-only** for cross-edition root-cause comparisons. Never modify Supabase artifacts when fixing the Neon edition.
- If an external deployment cannot proceed without protected secrets, account setup, free-plan confirmation or separate authentication, report the precise unmet gate and continue all safe, local and GitHub-hosted validation.

Implementation, deployment and release approval details: `docs/teacher-library-cloudflare-no-cost-activation.md`, `docs/teacher-library-staging-runbook.md`, `docs/teacher-library-validation-20261129.md`, and `docs/teacher-library-production-go-live.md`.
