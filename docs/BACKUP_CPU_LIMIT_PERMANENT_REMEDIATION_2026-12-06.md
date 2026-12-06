# Production incident remediation: encrypted backup verification CPU exhaustion

**Date:** 2026-12-06 (UTC)  
**Issue:** #140  
**Draft PR:** #141  
**Deployment:** NOT AUTHORIZED  
**Database schema installation:** NOT PERFORMED  
**Production feature flag:** `BACKUP_ASYNC_VERIFY_ENABLED` ABSENT/OFF

## Confirmed incident

The user provided a production Cloudflare Worker log export `logs-2026-12-06T16_28_09.184Z.txt`.
It records `edusentia-enterprise-neon-api` failing `POST /api/compat/functions/scheduled-backup` with HTTP 503, Cloudflare outcome `exceededCpu`, and exception `Worker exceeded CPU time limit` at 16:17:03, 16:17:51 and 16:19:58 UTC.

The latest full backup completed at 16:15:45 UTC with 93 completed encrypted object records and approximately 167 MB of protected data. Its `verification_status` was still `not_tested`, with `verification_notes='Verification started'`. A recovery test was left `processing` at 16:17:49 UTC. The last passed recovery test was December 3, outside the 72-hour launch gate.

These are confirmed **Worker execution failures**, not proof that the encrypted backup is corrupt. A 503 must NEVER be interpreted as a checksum failure or an intact restore.

The log also contains 117 HTTP 401 responses at `/api/compat/rpc/get_bootstrap_data`, indicating a repeated unauthenticated legacy RPC request pattern, and repeated informational cron entries `email_provider_not_configured`.

## Protected changes implemented in PR #141

- Full backup creation returns the persisted encrypted backup record without synchronously verifying it in the same request.
- An independent `BACKUP_ASYNC_VERIFY_ENABLED=true` flag, disabled by default, gates the resumable verification engine.
- The tenant-only, owner-review SQL candidate `database/proposed/0092_backup_async_verify_jobs.sql` creates a CAS leased journal, prevents concurrent active jobs per backup, records stages, preserves checksum counters, retries limited interruptions, and finalizes recovery evidence ONLY after every stage is complete. It **must not be installed automatically**.
- `dispatchBackupVerificationJobs` runs only under the existing five-minute Cron when flag and journal are present. It does one stage for a single rotating tenant per invocation: manifest identity and metadata, database decrypted digest/row counts, one object decrypted/checksummed per stage, then final success. There is no browser-side processing dependency.
- Schema-backed status and latest-job RPCs allow the UI to display queued, processing, passed, failed and interrupted states. An HTTP disconnect cannot generate another recovery test inadvertently.
- Stale legacy `processing` recovery rows older than 20 minutes are conservatively marked failed by an audited, separately gated reconciliation. **Never mark them passed.**
- `frontend/api-client.js` applies a 15-second 401 backoff for `get_bootstrap_data` until an authenticated session/login revalidates, reducing tight repeated unauthenticated request loops. Confirm that the offending deployed caller uses the Edusentia API client. Further instrumentation may be necessary for alternate legacy clients.
- The notification dispatcher rejects work when `RESEND_API_KEY` or `EMAIL_FROM` are absent and now also requires explicit `NOTIFICATION_EMAIL_LIVE_APPROVED=true` before releasing queued production notifications. Installing a new secret alone must not trigger bulk delivery. Owner must separately audit the production Worker secret names and sender domain.

## Installation / release safeguards

Do not merge PR #141, run the proposed SQL on Nipe, or activate the feature solely because unit tests pass. Before release:

1. **Source parity:** reviewed the preserved Library ZIP `Edusentia-Enterprise/Core Reference/Supabase/Edusentia-Enterprise-supabase repository.zip` read-only. The reference `release/r40-v9/tenant/edge-functions/backup-download-gateway/index.ts` uses Supabase Storage and Auth; `release/r40-v9/tenant/migrations/backup_restore_security_and_audit_hardening_v1.sql` provides tenant backup/audit controls. Neither supplies this Neon/Cloudflare per-tenant Cron dispatcher. Preserve business integrity checks, without copying Supabase runtime code, data or credentials into Neon. The historical GitHub reference remains separately inaccessible via connector.
2. **Disposable QA DB:** run `bash tests/backup-async-sql-smoke.sh` only against a disposable local PostgreSQL instance. GitHub workflow `backup-async-journal-qa.yml` provisions an isolated PostgreSQL service and never uses Neon. It checks stable leases, duplicate requests, premature pass rejection, counters, reduced grants and legacy reconciliation.
3. **Synthetic integration:** install the reviewed migration on a disposable isolated synthetic Neon tenant and provision synthetic protected R2 fixtures at least 167 MB total, at least 93 objects, without Nipe identifiers or copied school records. Test 500/503, simulated CPU termination, corrupt SHA-256, invalid key, failed decryption, network disconnect, expired session, duplicate clicks, 0-object backup and concurrent claims. Collect integrity and recovery proof.
4. **Resource plan:** verify the actual production Cloudflare Workers account CPU plan and R2 object sizes. Free Workers can be too CPU-limited to hash/decrypt even a single item; current source conservatively refuses >64 MB encrypted DB blobs, >96 MB decompressed DB and >32 MB single storage items rather than risk 128 MB memory exhaustion. If fixture exceeds those limits, use a suitable approved dedicated verifier/worker architecture. **Do not silently upgrade a paid plan or assume five-minute Cron can finish 93 items quickly.**
5. **Recoverable production hotfix gate:** backup freshness is currently NO-GO. The exact remediation release needs owner-reviewed emergency approval and independent R2/Neon restore evidence. If there is no current passed encrypted backup and restore proof, leave production unchanged. Do not create a fake pass, reduce the release gate, or unilaterally adjust `PAYSTACK_PROD_CODE_RELEASE_APPROVED`.
6. **Controlled rollout:** test the staging Worker with its own credentials first. Enable the flag only when schema, CPU capacity and functionality are verified. Run a Nipe pilot with read-only verification of the completed encrypted backup and check every R2 checksum. Only then enable normal recovery testing, and record a passed post-backup rehearsal as release evidence.
7. **Notifications:** the verified sender subdomain is `notify.edusentia.com`. Audit production Worker `RESEND_API_KEY` as a Secret and `EMAIL_FROM` as an environment variable; never copy the key into GitHub, logs or files. Verify one controlled recipient delivery, bounce suppression and sender alignment then set `NOTIFICATION_EMAIL_LIVE_APPROVED=true` only with explicit owner approval before enabling automatic notification dispatch. This configuration is separate from applicant email outbox approval and Paystack.
8. **Public signup and Paystack:** keep both disabled until the independent multi-school production gates are satisfied.

## Remaining engineering limitation

Even with a durable journal and one object per Cron, the current architecture still must read and decrypt a complete AES-GCM database blob in one isolated stage. A very large database may exceed a Free Worker quota or the bounded memory guard. The staging fixture and CPU configuration must prove that this stage succeeds. A dedicated Paid Worker/Queue consumer or a new chunked encrypted export format may be required for unusually large school backups.

**Do not claim permanent production resolution without this real-environment evidence.** This draft hardens the design and supplies a safe implementation to certify.

## Bounded Cron dispatcher follow-up (2026-12-06)

Draft-only hardening at PR #141: the first implementation scanned up to 100 active tenant databases per five-minute Cron and never considered tenants after the first 100. The current code now selects **at most one school** per Cron tick using a deterministic UTC five-minute slot, SQL `row_number()` across the complete eligible school roster, and `mod(slot, count)` rotation. It avoids processing 100 databases in one invocation and removes the static first-100 exclusion. Synthetic QA master read-only SQL returned the expected single QA tenant. This is **not** proof of production CPU capacity and is not an adequate final multi-school dispatcher.

**Capacity gate:** for 93 encrypted objects the journal needs approximately 96 stages (manifest, database, 93 objects, finalization). With one global stage every five minutes, the minimum no-retry time for one school is 8 hours; if 10 schools have simultaneous 93-object jobs, a simple equally shared rotation takes roughly 80 hours per school, outside the 72-hour target. Even smaller tenant counts are vulnerable to missed Cron invocations, idle-school slots, burst load, large database stages, and retries. Rotating the active roster does not know which tenants have queued work. It provides bounded fairness with a stable roster, **not** an enforceable freshness SLA. Changing eligibility or the roster mid-cycle may also shift the rotation.

**Before any multi-school release**, implement a persistent work-aware scheduler or Cloudflare Queue/Workflow with explicit per-job leases, bounded Worker CPU concurrency, tenant fairness, configured capacity and alerts for backup age/queue lag. Validate worst-case ≥167 MB/≥93 objects, multiple simultaneous schools, CPU interruptions, eligibility changes, lost leases and 72-hour freshness on the actual contracted Cloudflare plan. Avoid changing paid plan or creating billable infrastructure without owner consent. Keep `BACKUP_ASYNC_VERIFY_ENABLED` OFF and leave proposed migration 0092 uninstalled until independent staging acceptance and protected release authorization.

## Additional bounded pre-release acceptance, 6 December 2026

**Offline fixture added:** `tests/backup-167mb-synthetic-acceptance.mjs` uses synthetic bytes only (no real school data), seals exactly **167,369,898 bytes** across **93 AES-256-GCM protected R2-shaped objects** using the `NISB2` header, decrypts and checks all 93 payloads, reconstructs each to a disposable directory, verifies a compressed synthetic database payload, simulates interruption after 17 processed objects, reloads the durable file checkpoint and completes the remaining objects, and rejects tampered ciphertext and wrong-key decryption. It is run by the existing disposable PostgreSQL journal GitHub Actions workflow, which also tests a deliberately expired journal lease and rejects a stale Worker lease token. Both jobs are **synthetic OFFLINE tests**. The local run was successful at approximately 73 MiB peak RSS, but this RSS/CPU number is a Node process measurement, **not** Cloudflare's CPU or isolate memory accounting.

**Operational caveat:** the current application `recovery_test` routine and the proposed `backup_async_finish()` recovery job reassemble/decrypt/check rows and storage objects without importing the database snapshot into a fresh isolated PostgreSQL database. That is a useful integrity/reconstruction rehearsal, but it is **not evidence that a clean Neon tenant can be restored and started**. A full independent restore proof requires an isolated, access-controlled recovery environment, database schema import, relational integrity checks, R2 object restoration, representative UI/API smoke checks, and destruction of transient recovered data according to retention policy. Avoid labeling checksum-only results as full disaster-recovery restoration evidence.

**Actual Cloudflare CPU plan:** not verified. The official Workers docs as of 2026-11-25 state Free 10 ms CPU per HTTP/Cron invocation and Paid defaults of 30 seconds for sub-hour Cron (up to a configured 5 minutes); both tiers limit Worker isolate memory to 128 MB. Per-Worker CPU settings can differ from account defaults. The live Cloudflare dashboard audit was attempted with the user's connected automation profile, but could not run because that external browser-automation wallet had insufficient balance; no dashboard data was changed. Required read-only operator evidence: Cloudflare dashboard → Workers & Pages → `edusentia-enterprise-neon-api` → Settings → CPU Limits, plus account Workers plan and billing model. Do not infer active plan from past `exceededCpu` event timings; do not change plan or CPU settings without owner approval.

**Release NO-GO persists:** running this offline CI workflow does not install proposed SQL on a disposable Neon tenant, exercise Cloudflare Worker + R2 under realistic load, validate a real independent database restore, prove a fresh verified Nipe backup or satisfy the protected owner approval gate. Continue to keep `BACKUP_ASYNC_VERIFY_ENABLED` disabled and SQL migration proposed-only; keep public registration/Paystack Live off. No implicit authorization to deploy is created by a CI pass.

## Cloudflare production plan confirmed from owner dashboard, 2026-12-06

The owner supplied a screenshot of **Cloudflare → Compute → Workers plans** showing **Free: Current plan**, with **$0 base fee**, **100,000 requests/day** and **up to 10 ms CPU time per request**. The Paid column was an unselected Upgrade option, listed at **$5/month plus usage**, allowing substantially greater CPU time. This settles the **account plan**; it does **not** establish whether a separate per-Worker override exists. The owner's production Worker Runtime view did not expose a CPU-limit control, consistent with the Free plan.

Official 2026-11-25 Worker limits: https://developers.cloudflare.com/workers/platform/limits/ . Free HTTP and Cron limits are **10 ms CPU per invocation**; Paid defaults to **30 seconds for sub-hour Cron triggers** with configurable higher limits, while **128 MB memory still applies**. Therefore the 2026-12-06 production `exceededCpu` incidents, observed at 32–262 ms for failed requests, have an actionable infrastructure cause. Offline Node tests cannot validate this resource environment.

**Decision gate:** Production-grade 167 MB / 93-object AES-GCM verification, and eventually multiple schools, cannot be certified under the existing 10 ms limit. Two legitimate paths require owner selection: (1) explicitly approve Cloudflare Workers Paid at a $5/month minimum plus usage, set spending controls, and run actual staging Worker/R2 load tests before any protected deployment; or (2) retain Free and redesign the heavy verifier onto a separately approved execution service with suitable CPU/memory capacity and security. Do **not** assume upgrading alone proves memory safety, multi-school throughput, restored integrity, or completed protected release approval. Do not change the billing plan without explicit user action.

## Owner-approved Paid-plan approach, staging-only preparation (2026-12-06)

The owner explicitly approved the **Workers Paid approach at $5/month plus usage**, requested checkout guidance, spending safeguards and staging validation, and **prohibited production deployment**. This is approval of the **approach**, not evidence that account checkout was completed; plan remains last observed **Free** until the owner shows Cloudflare "Paid / Current plan" or a privileged read-only account check verifies it. No subscription change was performed by GitHub or this PR.

**Billing and continuity safeguards verified against current official Cloudflare documentation:**
- Workers Paid minimum subscription **$5 USD per month**, plus usage. Charges for R2/other Cloudflare services are separate. Source: https://developers.cloudflare.com/workers/platform/pricing/ .
- Cloudflare account Billing > Spend Management offers **Workers product-level spending limits** for request and CPU overage. A hard spending limit affects **all Workers in the account** and can stop the production API; it excludes the $5 subscription fee and other products, and is **not** an invoice ceiling. Prefer nonblocking usage/budget alerts during staging; do not configure a hard stop without an explicitly accepted availability trade-off. Source: https://developers.cloudflare.com/billing/manage/spend-management/ .
- On Workers Paid, CPU default is generally **30,000 ms** for HTTP and five-minute Cron; 300,000 ms maximum requires an explicit choice. Memory is still **128 MB per isolate**. Source: https://developers.cloudflare.com/workers/platform/limits/ .
- Account billing, subscription, payment method, spending cap and production Worker configuration changes must be performed or approved by the account owner, not implicitly by this PR.

**Staging-only code preparation:** `worker/wrangler.jsonc` now sets `env.staging.limits.cpu_ms=30000`; it does not set a global/production `limits` key, does not enable `BACKUP_ASYNC_VERIFY_ENABLED`, does not change staging's empty Cron list, and keeps Paystack/public commercial flags disabled. Regression tests in `tests/backup-async-contract.test.mjs` enforce these invariants. Changes exist **only on draft PR #141**, not any live deployment.

**Read-only staging preflight evidence:** on the latest previous commit, GitHub's public endpoint discovery found staging health **200**, anonymous-denial **401**, staging Pages **200** and a negative school resolver check (**staging school 404, production control 200**). This is **not** proof that the staging deployment points to the exact approved QA Neon project. A new direct read-only QA Neon check confirmed `damp-bird-25634962`, branch `br-cool-sun-be6i7z3v`, isolated synthetic tenant `edusentia_qa_000001`, existing `public.backup_exports`, and **absent** `public.backup_verification_jobs` / `public.backup_async_claim()`.

**Hold until owner checkout is confirmed:**
1. User checks out **Workers Paid** via Cloudflare Workers plans and enables **nonblocking billing alerts**; owner shows Paid "Current plan". Do not confuse the Cloudflare zone plan with the Workers account subscription.
2. Confirm staging deployed Worker uses precisely the QA Neon host/branch, dedicated `edusentia-teacher-library-staging` R2 bucket, staging-only secrets and no production keys. Never print secret values. Verify production code/version unchanged.
3. Review proposed migration 0092 against synthetic QA tenant schema and apply **only to a disposable cloned QA tenant/database** for acceptance, never production or an active school. Validate journal ACLs, idempotency, leases and race conditions.
4. Explicitly authorize one isolated staging Worker deployment from a reviewed branch using staging-only credentials and the `cpu_ms=30000` cap. Keep new feature OFF until isolated QA SQL and secrets are certified. Do not merge PR #141.
5. Upload *synthetic* encrypted content ≥167,369,898 bytes across ≥93 R2 objects to the dedicated QA bucket, with a synthetic database snapshot and no real Nipe data. Control object retention and cost; enable only staging journal/Cron as needed for a bounded test.
6. Capture actual Cloudflare Worker CPU-time, memory/exceededCpu, wall time, R2 operation outcomes and persistent job progress through 93 objects. Inject lost lease, duplicate request, disconnect, corruption and wrong-key failures. Ensure final "passed" only after independent evidence and meet the 72-hour freshness target. Persist logs/evidence without exposing sensitive records.
7. Separately rehearse **full isolated database+R2 restore**, verify expected schema/invariants and representative application functions, and confirm no writes or mixed credentials reach the Nipe production tenant. Check cleanup and retain only redacted results.
8. Only after all staging gates and a fresh verified Nipe backup, obtain a distinct **owner-approved protected production code-release** covering the exact commit, migration plan, rollback plan and temporary release gate controls. Paystack Live and public registration remain OFF.

**Current status: no production deploy; no staging Worker deploy, QA migration or fixture upload; no Cloudflare plan changes performed.**
