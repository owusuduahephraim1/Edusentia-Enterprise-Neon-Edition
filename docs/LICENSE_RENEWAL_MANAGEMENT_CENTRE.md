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


## Phase 1 restricted Worker identity: Renewal Centre only (December 5, 2026)

**Why not rotate the entire Worker immediately:** Production's existing `edusentia_runtime` inherits `neon_superuser` and has `BYPASSRLS`. The already-created and provisioned `edusentia_worker_login` is the correct login wrapper for the restricted `edusentia_worker_runtime` role, with no elevated rights. Production read-only proof: the wrapper has SELECT and EXECUTE for all four Renewal Centre master RPCs but cannot directly INSERT/UPDATE/DELETE the renewal proposals table. **Do not create an additional login role unnecessarily.**

The production Nipe isolated database is not yet fully compatible with a wholesale credential cutover: 142 `public` tables, 100 with RLS, 22 explicitly `edusentia_runtime`-scoped RLS policies; the restricted login can directly SELECT 12 public tables, but cannot directly SELECT `public.students`, `public.teachers`, `public.headteachers` or `public.student_reports`. Although many workflows use SECURITY DEFINER RPCs, the compatibility work must be proven by synthetic or nonproduction tests before any full Worker switch. **Do not grant blanket access to all legacy public tables or weaken those policies.**

**Isolated release design:**
- `DATABASE_URL` remains the existing privileged, maintenance-compatible Worker identity for legacy academic, login, finance and other operations. This is a **temporary compatibility exception**, not a claim that the whole Worker is least privileged.
- Provision a separate Cloudflare Worker encrypted secret named `LICENSE_RENEWAL_DATABASE_URL` pointing **only to the production master `edusentia`** with username `edusentia_worker_login`, SSL mode `require`, and the same Neon host/branch as `DATABASE_URL`. Do not put its password or full URI in GitHub, PR text, logs, client bundles or screenshots.
- `worker/src/renewal-db.ts` refuses to operate without this separate secret, without the expected role/database/Neon host, or when actual SQL identity and ACL checks fail. **No fallback to the elevated legacy role**. Platform Super Admin MFA/AAL2 auth is still performed before the renewal route.
- All five Renewal Centre SQL operations use the separate restricted connection. Existing tenant academic, SBA, Teacher Library and billing queries are deliberately unchanged.
- CI explicitly checks the **restricted login's** SQL permissions, while production maintenance still authenticates as `edusentia_runtime`. The deployment gate validates the presence of the encrypted secret's **name**, never its value, and blocks publication if absent.

**Safe staging and cutover sequence, requiring separate approvals:**
1. Run all draft PR #118 SQL acceptance, Worker TypeScript, unit and Chromium checks on the same SHA; do not modify production school records.
2. Install the restricted login credential for the **staging Worker first**, using Cloudflare's protected secret workflow and a synthetic staging Neon master: `npx wrangler secret put LICENSE_RENEWAL_DATABASE_URL --env staging`. Confirm only one master, the correct role, and the disabled billing switches. Updating a Cloudflare secret deploys a new Worker version, so this requires an approved staging window.
3. With a synthetic Platform Super Admin AAL2 test session, exercise GET proposals, draft save/update, approval, protected issuance blocked before the 48-hour window, cancellation and audit. A school-level System Administrator must not be able to use this route. Confirm master/tenant isolation, no payment, and no data leaks in errors.
4. **Do not rotate the existing production `DATABASE_URL`.** After separate production owner approval, provision the new encrypted restricted secret on the production Worker. This itself triggers deployment; verify previous Worker health and all legacy operations remain normal.
5. Arrange an explicit one-time production code-release authorization, merge/release reviewed HEAD only after protected secret and database gates pass, then test authenticated Platform Super Admin Renewal Centre in production using read-only GET first. Do not generate a Nipe code, save a production proposal or activate a licence without separate business/action approval.
6. Verify Nipe's live Professional Term 1 licence and 58 active students, three teachers, six draft reports, and disabled payments against the actual Neon records.

**Rollback:** If the new Renewal Centre errors, do **not** broaden the legacy role or bypass the restricted check. Restore the previous reviewed Worker/Pages deployment, leaving the old `DATABASE_URL` and `PROVISIONER_DATABASE_URL` untouched. No database downgrade is necessary: 0025l and 0025m are additive master migrations whose records and audits must remain intact. A secret removal/rotation also creates an immediate deployment and should be separately authorized. Validate API health, login, Teacher Library/SBA, academic records, and billing-disabled state after rollback.

**Remaining long-term work:** Replace legacy Worker use of `DATABASE_URL` with restricted master and tenant service accounts only after each direct SQL/table and RLS compatibility route is tested. This requires separate reviewed SQL grants/policies with tenant scoping, synthetic backups and a full production cutover plan. Do not remove legacy credentials while unverified routes exist.

**Evidence:** Current restricted login role attributes, memberships, master ACL, tenant RLS and missing direct table permissions were read from production Neon on December 5, 2026. Source code and full SQL tests are tracked in PR #118. Cloudflare secret provisioning and real authenticated staging acceptance have **not** been executed by this PR.


## Protected staging deployment path for PR #118 (December 5, 2026)

SQL-level staging acceptance is already verified on **Edusentia-Paystack-Synthetic-QA** (Neon project `damp-bird-25634962`, `qa-main`): owner-installed `0025l` and `0025m`, an actual `edusentia_worker_login` connection with SELECT/no direct table writes and four RPC EXECUTE rights, synthetic draft → approval → premature-issuance denial → cancellation, three audit events and no issued authorization. Live Nipe remained unchanged. This is **not** a live Cloudflare or browser AAL2 acceptance result.

The already-protected `.github/workflows/teacher-library-staging.yml` now has an explicit, **default-off** PR #118 staging gate:

1. In repository **Settings → Environments → teacher-library-staging**, provision the encrypted **environment secret** `LICENSE_RENEWAL_STAGING_NEON_URL` directly from the **synthetic QA Neon** project. This must be a `postgresql://` connection to database `edusentia`, login `edusentia_worker_login`, `sslmode=require` (or verify-full), and the exact same direct Neon host used by existing `TEACHER_STAGING_WORKER_NEON_URL`. Do not paste its value into GitHub code, chat, workflow inputs, logs, or browser screenshots.
2. Preserve the existing staging-only protected secrets and environment: `TEACHER_STAGING_WORKER_NEON_URL`, `TEACHER_STAGING_ADMIN_NEON_URL`, `TEACHER_STAGING_SESSION_PEPPER`, synthetic QA teacher credentials and narrowly scoped Cloudflare account/token secrets. Validate the approved QA host in `TEACHER_STAGING_NEON_HOST`, synthetic tenant DB `edusentia_qa_000001`, and dedicated staging R2/Pages resources.
3. After independent staging approval, temporarily set repository Actions variable **`LICENSE_RENEWAL_STAGING_PR_ENABLED=true`**. This opt-in enables the pre-merge **same-repository PR #118 branch only** to run its existing protected staging Worker/Pages workflow. The workflow first runs synthetic-data quarantine, then validates the renewal URL hostname/login, migrations and least-privilege ACL. Missing or wrong credentials **stop the job before deployment**.
4. The renewed Worker secrets are written to a temporary `0600` file supplied to Wrangler `--secrets-file`; no credentials are printed. Only the staging Worker `edusentia-enterprise-neon-api-staging`, staging Pages `edusentia-library-staging` and staging R2 bucket are deployable; Cloudflare auto-provisioning is disabled. An unauthenticated GET to `/api/platform/license-renewals` must return HTTP 401.
5. With a **synthetic Platform Super Administrator AAL2 session**, manually verify the renewal UI on desktop/mobile, save/approve/cancel, reject unauthorized school administrators and early issuance, verify audit history and preservation of the synthetic school data. This browser acceptance is **not** fully automated by the staging workflow. Never generate real production codes.
6. Set `LICENSE_RENEWAL_STAGING_PR_ENABLED=false` immediately after staging QA, even if a workflow fails. Confirm PR #118 is still draft and unmerged. Production renewal secret installation, source merge, application rollout and Nipe code authorization require separate approvals.

This procedure uses existing GitHub Actions, Neon and Cloudflare accounts; **no TinyFish account, browser-agent top-up or additional browser subscription is required**. The Cloudflare secret and deployment cannot be completed from this conversation's read-only Cloudflare access. Do not substitute production credentials or bypass the protected GitHub environment.

## QA acceptance closeout and production recovery gaps (December 5, 2026)

This chronological section **supersedes older statements above that staging deployment or real AAL2 testing is still pending**. It does **not** grant authority to publish to production.

**Evidence and result:**
- Protected nonproduction GitHub workflow [#743](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47523249806) succeeded on reviewed staging commit `c34a1bb4d0df944a95c51f926356a9b12645bcc0`. It deployed only the separate QA Worker and Pages, verified synthetic-data quarantine, restricted renewal login, SQL migrations 0025l/0025m, RPC rights, anonymous HTTP 401, staging R2 and frontend configuration.
- A **real synthetic Platform Super Administrator** then signed in with AAL2, opened the Renewal Management Centre, saved a draft, corrected the date, approved immutable terms, and cancelled with an explicit reason. QA Neon read-back: proposal `28744fee-3f86-449f-bd16-4edae3216181` cancelled at `2026-12-05T13:26:59.136Z`, approved at `2026-12-05T13:22:15.919Z`, Starter / Term 2, coverage `2027-04-05T00:00:00Z` to `2027-07-04T23:59:59.999Z`, zero new grace. Four per-proposal audit events show initial draft, corrected draft, approval, and cancellation. No authorization code or licence activation occurred. QA tenant remains Starter Term 1, active, expiry `2027-04-04T23:59:59.999Z`, original 14-day grace.
- Production master has **zero** renewal proposals and both 0025l/0025m migration markers. Nipe remains Professional Term 1, active, expiry `2026-12-18T23:59:59.999Z`, zero-day grace.

**UI improvement after staging #743:**
- Screenshot acceptance exposed three vertically stacked, cramped counters because `.pa-metric-grid` and `.pa-metric` lacked styles. Introduced **renewal-only** stylesheet `frontend/license-renewal-centre.css`, scoped panel class, accessible/keyboard-scrollable labelled tables, mobile/tablet/desktop card layouts and cache-busted frontend references.
- Added real Chromium synthetic visual acceptance `scripts/license-renewal-browser-smoke.mjs` (1440, 760 and 390 pixel viewports), no overlapping cards, mobile-only table scrolling, accessible keyboard region, no premature issuance button, and draft dialog fitting the viewport; CI stores desktop/mobile screenshots under `licence-renewal-responsive-qa`.
- **These latest styling changes are committed to PR #118 but have not been published through another protected staging Worker/Pages workflow.** Run current HEAD's tests, then re-run the protected `workflow_dispatch` branch `feat/license-renewal-management-centre` with synthetic host `ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech`, tenant DB `edusentia_qa_000001`, and `confirm_nonproduction=true`. Reinspect the refreshed real staging page on desktop and mobile. Do not deploy the visual patch to production on its own.

**Recovery and release gaps verified read-only on production Neon:**
- Six manual snapshots exist, including `edusentia-pre-license-renewal-0025l-2026-12-05` at 10:26 UTC and `edusentia-pre-0025m-licence-runtime-grants-2026-12-05` at 10:42 UTC. Both predate the respective migrations. The default production branch has **no automatic snapshot schedule configured**.
- Read-only queries found **no** rows in `app.backup_exports` and `platform.release_gate_runs` in the production master. This does not prove a backup is missing elsewhere, but there is no verified current application-level backup export or release-gate record in those tables.
- Older recovery branches include restorations from earlier snapshots, but no **fresh, post-renewal** independently tested recovery has been demonstrated. A controlled, permissioned pre-release backup/snapshot, restore validation (isolated destination) and previous Worker/Pages version identification remain mandatory. Do not overwrite or restore the live production branch during testing.
- Production Neon default branch currently reports `protected=false`; evaluate production branch protection with the owner before release, considering any restrictions on legitimate maintenance.

**Production release remains CLOSED:** PR #118 stays draft/unmerged. Verify latest exact SHA CI, staging visual review, owner-approved backup/rollback proof, production Worker restricted encrypted-secret binding, preserved legacy `DATABASE_URL`, disabled live Paystack and checkout, one-time code-release gate with prompt reset, and an explicit owner sign-off before any merge. Nipe Term 2 proposal creation, actual code issuance, delivery and MFA redemption each require their own separately authorized operational step.
