# Teacher Library: Production Go-Live and Rollback Checklist

Project: Edusentia Enterprise Neon Edition. Draft PR #55.
Release approach: GitHub Actions + official Cloudflare Wrangler ONLY. No TinyFish.
Status: release must FAIL CLOSED. Do not merge or deploy if privacy, staging, recovery, cost, or authorization gates are incomplete.

## A. Verified automatically, no paid browser automation

- [x] Worker TypeScript check, route authorization and R2 scope mocks; full existing regression suite.
- [x] Chromium teacher UI, mobile navigation and A4 PDF smoke with synthetic curriculum.
- [x] Local Wrangler R2 put/get/byte-compare/delete; both Worker bundles pass Wrangler dry runs.
- [x] Teacher scheme-PDF extraction uses a PWA-cached same-origin PDF.js worker instead of a runtime CDN. Both staging and production Pages workflows stage the SHA-256-pinned worker from the preserved Supabase reference during their build. GitHub CI checks its integrity, with release blocked if the worker is unavailable or altered.
- [x] Actual PostgreSQL 17 application of three Teacher Library migrations (0089, 0090, 0091).
- [x] Tenant mismatch, assigned/unassigned teacher, enabled-by-Principal, week confirmation, dated lessons, submit/approval, restricted resource read/archive and default-off AI logic.
- [x] Independent teaching schemes and lesson plans for two basic-level class/subject combinations.
- [x] Read-only SQL verifier checks eight RLS tables, direct table privilege denial and authorized Worker RPCs.
- [x] Synthetic PostgreSQL backup/restore rehearsal, verifying migrations, RLS, schemes, lesson plans and audit events.
- [x] Clean isolated synthetic new-school SQL installation with Teacher Library OFF by default.
- [x] Production Worker workflow reordered to install and verify all school schemas before live Worker deployment.
- [x] Production Worker deployment retains existing Neon wrapper passwords and Cloudflare secret bindings rather than issuing interim Worker deploys through repeated wrangler secret put commands. Missing secrets fail closed.
- [x] Pages workflow now defers backend-affecting pushes and verifies schema and the deployed Worker Teacher Library 401 route.

These are meaningful integration and recovery tests, but do not substitute for a live authenticated staging session, school data row-level reconciliation, or a verified private R2 backup restoration. A fresh Neon production snapshot was separately restored to an isolated recovery branch on 29 November 2026; see Section D.

## B. Remote staging: required, not yet completed

- [ ] Create a **schema-only QA branch within the existing Neon project**, using Neon's Console **Schema only** option. Do not use an ordinary parent-data branch or the copied private validation branch. Seed only QA synthetic identities, keep credentials isolated, and run the exhaustive read-only schema-only inherited-database emptiness guard before staging deployment.
- [x] Verify the existing Cloudflare account already has the private staging R2 bucket; no additional Cloudflare account or R2 bucket is needed. A protected GitHub Actions real R2 synthetic file put/get/byte-check/delete passed on 29 November 2026 (run 46301303410). This is not an actual school-backup restore.
- [ ] Verify usage costs before activating the schema-only QA branch or any remaining Cloudflare staging Worker/Pages resources. On 29 November 2026 the existing Scale project had 21 branches (Neon's published allowance: 25); compute, storage, and transfer remain usage-billed. **Do not create another Neon project** for this release.
- [x] Existing staging R2 bucket `edusentia-teacher-library-staging` confirmed from the account and by a successful live Wrangler round-trip.
- [ ] Verify or provision staging Worker `edusentia-enterprise-neon-api-staging` and staging Pages project `edusentia-library-staging`, with production branch `teacher-library-staging`, **under the same existing Cloudflare account**. Read-only inventory found neither resource as of 29 November 2026. No workflow automatically creates them.
- [x] Configure protected GitHub Actions `teacher-library-staging` environment with `TEACHER_STAGING_CF_API_TOKEN` and `TEACHER_STAGING_CF_ACCOUNT_ID`; credential presence and read-only inventory passed in CI (run 46300789485).
- [ ] Configure required environment reviewers where supported and **only after a clean synthetic QA backend exists** add separate `TEACHER_STAGING_ADMIN_NEON_URL`, `TEACHER_STAGING_WORKER_NEON_URL`, `TEACHER_STAGING_SESSION_PEPPER` (32+ characters), and synthetic QA teacher credentials. Never reuse production or cloned-student credentials.
- [ ] Confirm the new schema-only branch's initialization provenance, rotate/restrict staging roles, independently verify the direct QA host, set `TEACHER_STAGING_NEON_HOST` to the verified host, and run `verify-teacher-staging-data.mjs` against **all inherited named databases** and the new QA tenant. The historical private validation host must never be publicly deployed.
- [ ] Enable repository variable TEACHER_STAGING_PR_ENABLED=true only for reviewed staging runs, then turn it off after successful QA.
- [ ] Run the guarded staging workflow. Require green migration, RLS, synthetic-data guard, Worker health, unauthenticated 401, denied origin 403, private remote R2 round-trip, Pages config validation **and authenticated synthetic teacher login, workspace and Principal-only setting denial**. The synthetic teacher email/password are protected environment secrets and the QA tenant code is a repository variable.
- [ ] Confirm the published staging UI origin https://edusentia-library-staging.pages.dev matches the committed config.js and exclusively calls the staging Worker. The official Cloudflare dummy Turnstile test sitekey is enabled ONLY on staging with a separately scoped synthetic-only secret, never on production.

If staging protection, credentials or cost checks cannot be proven, STOP, keep production intact.

## C. Supervised school acceptance tests on staging

Use synthetic teacher and Principal accounts, synthetic Basic 3/Mathematics and Basic 4/Science lessons, and no actual pupil data.

- [ ] Principal finds the module OFF initially and explicitly enables it, leaving AI OFF.
- [ ] Teacher sees only assigned class and subject options.
- [ ] Upload separate scheme-of-learning PDFs for each level/subject; confirm correct academic year and term.
- [ ] Confirm extracted curriculum by week and source page. An image-only PDF must produce clear manual verification guidance and must not invent content.
- [ ] Select days, session count and timetabled start/end times; ensure weekends and out-of-term lessons are refused.
- [ ] Generate distinct weekly, class-specific, subject-specific A4 PDFs using the uploaded JPG/PNG template; inspect layout, margins, page breaks and image clarity.
- [ ] Teacher submits, Principal approves or requests changes, teacher revises, and audit trail records all actions.
- [ ] Upload a teaching resource; verify assigned teacher download, unassigned and other-school refusal, and no download after archive.
- [ ] Test expired session, mismatched tenant ID, attacker CORS origin, oversized upload, invalid MIME, mobile and desktop behavior.
- [ ] Confirm no personal information is present in staging database, R2 keys, logs, screenshots or examples.

## D. Real production backup and readiness

- [x] Create fresh pre-release production Neon snapshot `edusentia-pre-teacher-library-release-2026-11-29` and restore it **without finalizing** into isolated branch `recovery/teacher-library-prerelease-20261129`. Both NIS and WWM tenant database schemas were queryable and matched production column schema fingerprints (1,569 columns each).
- [ ] Verify protected school-record row-counts/integrity with authorized recovery credentials, and check private R2 encrypted full-backup/retention inventory and an actual backup-package restore. The Neon snapshot alone does **not** establish offsite object recovery.
- [ ] Record the last known good Worker version, Pages deployment and repository commit; establish a rollback owner and maintenance/change window.
- [ ] Verify production owner bootstrap, existing R2 and existing Worker. The revised workflow no longer auto-creates possibly billable Cloudflare resources.
- [ ] Apply all additive Tenant Library migrations to template and every isolated-ready school, then run the read-only scripts/verify-teacher-production-readiness.mjs check before Worker secrets or code are changed.
- [ ] Confirm backups remain decryptable and scheduled backup/restore flows are unaffected. Preserve independent production cookies and do not enable paid AI or new maintenance cron tasks.

## E. Ordered production rollout

1. Keep PR #55 draft until all remote acceptance, recovery and cost gates are satisfied and there is designated release authorization.
2. Confirm backup, assign recovery approver and review the PR.
3. Merge only when authorized. The production Deploy Cloudflare Worker GitHub Actions job must verify the owner bootstrap and existing R2/Worker, install master and tenant schemas, verify every isolated school, install required restricted Worker credentials, and only then deploy the Worker.
4. Require live Worker health and anonymous 401 on the Teacher Library context route.
5. On successful Worker workflow completion, the Deploy GitHub Pages workflow validates all Tenant Library schemas and the Worker route again before PWA publication. Refuse manual bypasses if it fails.
6. Confirm the live Pages commit ID, service worker cache, unchanged existing school modules and disabled-by-default Teacher Library.
7. Enable the module for ONE expressly approved pilot school using Principal settings; AI remains OFF. Observe traffic, SQL errors, audit events, private R2 and PDF quality.
8. Expand school by school only after written pilot acceptance.

## F. Rollback

- Before Worker deployment, stop on any migration, backup, cost or permission failure. Review additive SQL already applied. Never drop school records to revert.
- After Worker deployment but before Pages, use official Cloudflare version/rollback tooling to restore the recorded safe Worker and recheck health.
- After Pages release, redeploy the previous approved Pages artifact/commit through protected GitHub Actions and confirm service worker cache refresh.
- If tenant data integrity is affected, disable the feature, preserve logs and engage authorized Neon backup/recovery owners. Do not delete projects, drop live school databases or purge production R2 buckets.
- If bills appear, keep AI disabled and stop nonessential staging consumption while confirming service pricing and existing quotas.

## G. Evidence and sign-off

| Gate | Status |
| --- | --- |
| Credential-free CI and local R2 | PASSED on the last green PR run |
| Real PostgreSQL SQL tests and synthetic backup/restore | PASSED on the last green PR run |
| Remote staging R2-only synthetic put/get/check/delete | PASSED (run 46301303410) |
| Remote Cloudflare Worker/Pages and clean Neon synthetic staging | NOT VERIFIED |
| Authenticated live staging Teacher/Principal acceptance | NOT VERIFIED |
| Fresh production Neon snapshot isolated restore and schema parity | PASSED (29 November 2026) |
| School row-level integrity and private R2 full-backup recovery | NOT VERIFIED |
| Cloud provider no-extra-cost eligibility | NOT VERIFIED |
| Production release authorization | NOT GRANTED |

Release rule: If any remote gate is unverified, do not merge the draft PR or deploy to production.
