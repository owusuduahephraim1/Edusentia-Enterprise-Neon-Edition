# Teacher Library: Production Go-Live and Rollback Checklist

Project: Edusentia Enterprise Neon Edition. Draft PR #55.
Release approach: GitHub Actions + official Cloudflare Wrangler ONLY. No TinyFish.
Status: owner-selected **direct production upgrade with a limited live-school pilot**. A separate schema-only Neon branch and remote staging Worker/Pages are OPTIONAL, not release prerequisites. Do not merge or deploy until production backup/recovery evidence, safe database migration readiness, rollback ownership, permissions and release authorization are confirmed.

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

These are meaningful integration and recovery tests, but do not substitute for a supervised production pilot, school data row-level reconciliation, or a verified private R2 backup restoration. A fresh Neon production snapshot was separately restored to an isolated recovery branch on 29 November 2026; see Section D.

## B. Production-first release path chosen by the owner

**Decision, 29 November 2026:** The owner prefers upgrading the existing Edusentia Neon Edition directly and testing with real teachers and principals in a **limited, opt-in production pilot**. A schema-only Neon staging branch is **not required**. This supersedes the earlier prerequisite to create a schema-only branch, dedicated staging Worker, and staging Pages project. Neon's legacy `edusentia_provisioner` role prevented schema-only branch creation, and deleting/changing that production role to work around the error is **not authorized**.

- [x] Existing PR automated checks passed: synthetic PostgreSQL 17 migrations/RPCs, app/Worker controls, PDF/browser tests and staging-only R2 remote round-trip. These do not involve production student data.
- [x] Production Tenant Library setting is explicitly **disabled by default**, including AI; only designated school leadership can enable it.
- [x] Recheck the existing production Neon snapshot and isolated recovery branch (29 Nov 2026): NIS and WWM core aggregate table counts match the live main branch for students, teachers, classes, subjects, class-subject assignments, profiles, migration records and backup metadata. This does NOT prove encrypted R2 backups or a complete functional restore.
- [x] **NIS** (pilot school): latest encrypted full backup completed 29 November 2026 at 21:55 UTC, independently marked verified at 21:58 UTC, expiry 29 December 2026; the matching in-memory recovery test **passed**, checking 65 tables, 1,223 rows and 91 protected objects (165,993,598 bytes). Its production backup-readiness SQL predicate returned 1 on 30 November 2026. NIS is eligible for the backup portion of a controlled release; this does not authorize an automatic merge.
- [x] **WWM** is an onboarding-only school with no operational school data: a read-only count across all 124 public tables found only 1 bootstrap profile, 1 school-setting record, 1 assessment scheme, 2 assessment components, 6 grading scales, 1 finance-hold policy and 14 audit events. It is **not an empty database**, and its onboarding records are present in the validated Neon recovery snapshot. The owner explicitly limited real-user pilot testing to NIS. WWM has no recorded full backup or recovery test and **must not enable the Teacher Library** during this pilot.
- [ ] A narrowly coded, fail-closed WWM registration-only backup exception has been added to the release preflight. It requires the exact WWM tenant code and database plus an exhaustive repeat count of all public tables. Any new operational row, excess onboarding row, unknown table inventory, foreign table or role/query error **blocks deployment**. Verify the production preflight in protected GitHub Actions before merging.
- [ ] Verify additive/idempotent migrations 0089-0091 and all existing tenant databases in a reviewed maintenance window, with read-only preflight/verification as established in the production GitHub Actions workflow.
- [ ] Merge PR #55 only with explicit release approval. Existing Worker, Pages and role credentials must be preserved and the standard production deployment checks must pass.
- [ ] Initially leave the new Teacher Library OFF for every school. Confirm existing core school workflows, Worker health, anonymous API denial, and frontend version before enabling a school.
- [ ] Enable **one expressly approved pilot school only**, with AI OFF, and invite its actual assigned teachers and Principal to test the feature using appropriate school-owned schemes and **no pupil-identifying data in test uploads**.
- [ ] Monitor authorization, upload sizes, R2 scoping, PDF fidelity, weekly scheduling, audit trail and error rates. Correct reported defects through normal reviewed GitHub releases; expand school by school only after pilot sign-off.

**Optional later:** The previously developed protected Cloudflare staging workflow, R2 integration test and synthetic Neon schema-only safety scan remain available for a future independent QA environment. They are **not** prerequisites for this owner-selected release path, and must not be enabled with copied school data. No staging project, staging Worker, staging Neon branch or extra subscription needs to be created to proceed.

## C. Supervised real-user acceptance during the limited production pilot

Pilot administrators and teachers use their real assigned school roles and class/subject relationships. Principal must opt in; keep the feature OFF for everyone else until pilot acceptance. Use non-sensitive sample schemes, templates and lesson content, not pupils' personal information. A failed pilot means disable the Teacher Library for that school immediately and triage the report, without weakening other system permissions.

- [ ] Principal confirms the module OFF initially, then explicitly enables it for the approved pilot school; AI remains OFF.
- [ ] Teacher sees only actually assigned class and subject options.
- [ ] Upload separate school-approved scheme-of-learning PDFs for each level/subject; confirm correct academic year and term.
- [ ] Confirm extracted curriculum by week and source page. An image-only PDF must produce clear manual verification guidance and must not invent content.
- [ ] Select days, session count and timetabled start/end times; ensure weekends and out-of-term lessons are refused.
- [ ] Generate distinct weekly, class-specific, subject-specific A4 PDFs using the uploaded JPG/PNG template; inspect layout, margins, page breaks and image clarity.
- [ ] Teacher submits, Principal approves or requests changes, teacher revises, and audit trail records all actions.
- [ ] Upload a non-sensitive teaching resource; verify assigned teacher download, unassigned and other-school refusal, and no download after archive.
- [ ] Test expired session, mismatched tenant ID, attacker CORS origin, oversized upload, invalid MIME, mobile and desktop behavior using non-sensitive pilot content.
- [ ] Confirm no pupils' personal information is introduced into pilot uploads, logs, screenshots, PDFs or examples.

## D. Real production backup and readiness

- [x] Create fresh pre-release production Neon snapshot `edusentia-pre-teacher-library-release-2026-11-29` and restore it **without finalizing** into isolated branch `recovery/teacher-library-prerelease-20261129`. Both NIS and WWM tenant database schemas were queryable and matched production column schema fingerprints (1,569 columns each).
- [x] Isolated recovery branch aggregate counts matched live production for both active schools across key school tables; no personal rows were read or modified. The recovered snapshot remains a separate branch, not a production rollback.
- [x] NIS latest 29 November 2026 encrypted full-school backup is verified, unexpired and matched to a successful non-destructive recovery test; no live data was overwritten. WWM remains strictly onboarding-only, with initial profile, settings, curriculum defaults and audit events, and no operational school records across 124 public tables at the latest preflight. The owner's NIS-only rollout uses the narrowly bounded WWM onboarding exception; it is revoked automatically when WWM accumulates any additional school records. Neon snapshot parity exists but is not equivalent to an encrypted WWM R2 backup.
- [ ] Record the last known good Worker version, Pages deployment and repository commit; establish a rollback owner and maintenance/change window.
- [ ] Verify production owner bootstrap, existing R2 and existing Worker. The revised workflow no longer auto-creates possibly billable Cloudflare resources.
- [ ] First pass `scripts/verify-teacher-production-backup-readiness.mjs` across all isolated-ready schools: **NIS requires a current encrypted, verified, unexpired and non-destructively recovery-tested full backup**; **WWM without such backup must pass the exact, exhaustive onboarding-only table-count restriction**. Any other school must have a verified backup and passed recovery test. Only then apply the additive Tenant Library migrations to the template and isolated-ready school databases. The existing read-only `scripts/verify-teacher-production-readiness.mjs` checks migrations, RLS and API grants before Worker code is changed.
- [ ] Confirm backups remain decryptable and scheduled backup/restore flows are unaffected. Preserve independent production cookies and do not enable paid AI or new maintenance cron tasks.

## E. Ordered production rollout

1. Keep PR #55 draft until production backups and restore readiness, database preflight, rollback ownership, existing-infrastructure requirements and designated release authorization are verified. The optional remote staging workflow is not a prerequisite.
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
| Separate Neon branch / remote Cloudflare staging | OPTIONAL; NOT REQUIRED BY OWNER |
| Authenticated pilot Teacher/Principal acceptance in existing system | PENDING, AFTER PROTECTED RELEASE |
| Fresh production Neon snapshot isolated restore and schema parity | PASSED (29 November 2026) |
| Isolated Neon recovery branch core row-count parity | PASSED (29 Nov 2026) |
| NIS current encrypted full backup and non-destructive recovery test | VERIFIED (29 Nov 2026; 30 Nov read-only preflight) |
| WWM no operational activity / narrowly constrained onboarding-only exception | VERIFIED FROM AGGREGATE COUNTS; NEW CI GATE PENDING |
| Production infrastructure reuse; no new staging resources | PLANNED; CHECK FOR ANY NEW BILLING BEFORE CHANGE |
| Production release authorization | NOT GRANTED |

Release rule: Do not merge or deploy until production backup/recovery, authorized tenant migration safety, rollback owner, existing secret/bucket preservation and release approval are verified. **Remote staging is optional, not a blocker**. Enable Teacher Library at one approved school only after a passing production deployment; expand only after real-user pilot sign-off.
