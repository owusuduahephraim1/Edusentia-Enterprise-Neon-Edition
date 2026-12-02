# Ghana Stage 3: Clean Synthetic-Only Staging Pilot

Project: Edusentia Enterprise Neon Edition, draft PR #86.
Status, 2 December 2026: **Not yet deployed to staging or production**. The staging Worker returned HTTP 404 and staging Pages was unreachable on the latest read-only probe. The existing Neon branch "validation/ghana-stage3-release-20261202" contains copied school records and is **not an approved public staging target**.

## 1. Prepare a clean QA branch, not a production clone

Neon supports **Schema only** branches. The connected branch-creation action does not expose that option. In Neon Console, open project "Edusentia-Enterprise-Neon-Edition" (project ID calm-grass-25059501), select Branches > New branch, choose the production root as source, and select **Schema only**, not Current data. Name it "staging/ghana-stage3-clean-qa", set short expiration and minimum compute, and check plan usage before creating it. No zero-cost guarantee is made.

On the clean branch, provision the existing Edusentia control schema with only synthetic QA school records. Use one isolated QA school database "edusentia_qa_000001", QA tenant code beginning QA_, and separate synthetic Teacher, System Administrator and Principal accounts under example.test or example.invalid. Both leaders must require MFA. Enable SHS only in the synthetic school. Do not copy any existing learner, session, password, school name, photo, finance item or backup data. Apply 0089-0096 as applicable and pass both the existing Teacher Library and Ghana Stage 3 SQL postflight checks.

**Security:** Schema-only branches may inherit dozens of empty database names and a connection-disabled tenant template. The staging guard now checks up to 100 named inherited databases. It also requires the QA maintenance identity to have PostgreSQL BYPASSRLS visibility and explicitly disables row-filtering during the scan, so hidden school rows cannot be mistaken for an empty database. **Every nonempty, inaccessible, RLS-hidden or foreign-backed database still fails closed**. Do not relax this guard to deploy a public Worker. Resolve any uninspectable schema in an approved clean QA environment instead.

## 2. Existing dedicated Cloudflare staging resources

The gated workflow will verify, but NEVER auto-create:
- Staging Worker: edusentia-enterprise-neon-api-staging.
- Staging private R2 bucket: edusentia-teacher-library-staging.
- Staging Pages project: edusentia-library-staging, branch teacher-library-staging.
- Independent staging-only database credentials, session pepper and Turnstile test keys.

The public endpoints were not live at the last check. A private database SQL rehearsal is not an authenticated web-application pilot.

## 3. GitHub Environment, secrets and variables

In Settings > Environments > teacher-library-staging, save the staging-only encrypted secrets: TEACHER_STAGING_CF_API_TOKEN, TEACHER_STAGING_CF_ACCOUNT_ID, TEACHER_STAGING_WORKER_NEON_URL (restricted staging Worker login), TEACHER_STAGING_ADMIN_NEON_URL (staging maintenance role), TEACHER_STAGING_SESSION_PEPPER, TEACHER_STAGING_QA_TEACHER_EMAIL, TEACHER_STAGING_QA_TEACHER_PASSWORD, GHANA_STAGE3_QA_ADMIN_EMAIL, GHANA_STAGE3_QA_ADMIN_PASSWORD, GHANA_STAGE3_QA_PRINCIPAL_EMAIL, GHANA_STAGE3_QA_PRINCIPAL_PASSWORD, and (for already enrolled QA MFA) GHANA_STAGE3_QA_ADMIN_TOTP_SECRET and GHANA_STAGE3_QA_PRINCIPAL_TOTP_SECRET. Initial synthetic MFA enrollment can use its server-generated QA setup seed without printing it.

Configure non-secret settings: TEACHER_STAGING_NEON_HOST (exact approved direct staging host, never production or a copied-data branch); TEACHER_STAGING_TENANT_DB=edusentia_qa_000001; TEACHER_STAGING_QA_TENANT_CODE (QA_ prefix); GHANA_STAGE3_QA_STUDENT_ID (unused synthetic UUID); GHANA_STAGE3_QA_WRITE_CONFIRMATION=yes-qa-only. Keep GHANA_STAGE3_STAGING_PR_ENABLED=false until all infrastructure and QA identity setup is complete. The explicit repository variable GHANA_STAGE3_STAGING_PR_ENABLED=true then permits the **same-repository Ghana PR staging run only**. Do not share credentials, MFA seeds or connection strings in the chat or PR.

## 4. Gated one-time staging pilot

The existing workflow .github/workflows/teacher-library-staging.yml runs in this order:

1. Confirm isolated QA-only Neon credentials, exact host, separate R2 bucket, distinct session cookie, disabled cron jobs, and MFA-ready synthetic users.
2. Run read-only Teacher Library and Ghana Stage 3 tenant SQL verifiers.
3. **Quarantine check:** inspect all inherited database names and count school/user/student rows; fail if anything cannot be proved synthetic-only and empty as required.
4. Only after the quarantine succeeds, seed ONE synthetic student in the QA school using tests/fixtures/ghana-stage3-staging-qa-learner.sql. The fixture fails unless the Administrator and Principal are distinct, MFA-enabled QA accounts and all learner tables were empty.
5. Deploy only the staging Worker, then test staging HTTP health, identity and authentication; test only the dedicated R2 bucket; publish only the pre-existing staging Pages project.
6. Run the authenticated teacher QA smoke and scripts/ghana-stage3-staging-authenticated-smoke.mjs. Ghana smoke completes actual login and TOTP MFA for distinct synthetic Administrator and Principal, tests default-off CASS, policy activation, prevented Principal writes, submission, independent review, stale revision rejection and non-certification of WAEC status.
7. Logout QA sessions. No passwords, codes, cookies, learner data or evidence contents should appear in job logs.

The QA evidence and append-only audit remain in the **synthetic-only staging database** for review; it is not automatically deleted by the smoke test. Repeat the pilot on a freshly provisioned clean QA branch. Expire the temporary branch through its configured TTL or an appropriately authorized QA disposal procedure.

## 5. Go/no-go

The staging pilot cannot be marked complete until the protected deployed environment and real two-officer MFA acceptance run PASS. Synthetic PostgreSQL, Chromium UI mocks and temporary Neon database SQL alone do not count as a complete pilot.

After the pilot passes, retain the existing separate school data protection/retention sign-off and the explicit owner authorization to merge PR #86. The production workflow must rerun backup and tenant security gates before deploying, while each live school starts with CASS evidence collection disabled. This feature does NOT submit data to WAEC or determine official eligibility.

Official reference: https://neon.com/docs/manage/branches (Schema only branch selection). See also docs/GHANA_CASS_2027_RELEASE_APPROVAL.md.
