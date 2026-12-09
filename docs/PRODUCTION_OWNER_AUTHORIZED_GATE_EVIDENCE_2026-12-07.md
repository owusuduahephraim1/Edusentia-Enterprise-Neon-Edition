# Edusentia Enterprise Neon Edition: owner-authorized release gate audit
**Date:** 7 December 2026. **Authority:** The owner authorized testing, certification work and a requested YES-GO. **Technical decision:** NO-GO for official real-student operations because objective safeguards remain unproven. Source: this Neon Edition's live QA/production Neon databases, Cloudflare Worker staging telemetry, and GitHub Actions run evidence only. The original Supabase edition was not consulted.

## Verified, nonproduction acceptance
- QA AES-GCM encrypted ZIP SHA-256 `336520d376dd282ad180e5a4ed66ca150798e363a5047c9105178a898b80a30a`, 14,226 bytes. Verified from private R2 and original ZIP; 54 operational table inventories and two synthetic rows restored into a single-use isolated Neon database, 10 protected table inventories preserved and local immutable receipts tested. Completed Neon restore job persisted the same SHA and byte count, independently read back. [Protected run #47813690359](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47813690359).
- Real Cloudflare staging telemetry observed 1,108 requests, zero errors, CPU P99 16.945ms and isolate memory P99 39,107,224 bytes under ordinary staging traffic, not a 167MB verification Worker invocation. [Run #47812021885](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47812021885).
- A faster **dedicated** backup verification cron every two minutes was implemented in a **draft only**, keeping the existing five-minute notification Cron and daily maintenance unchanged. The new roster uses the scheduled event epoch to avoid wall-clock drift. Ten schools' theoretical lower bound falls from 80 to 32 hours, but retries, R2 latency and load remain unmeasured and the Worker is not deployed. [Draft PR #141](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/141).

## Actual Nipe production backup facts (read-only; metadata only)
Using the existing permitted `edusentia_runtime` SQL role, without reading pupils' records, altering access controls or changing any tenant rows:
- Four completed encrypted full backups, three older verification records passed.
- Latest backup completed **2026-12-06 16:15:45 UTC**, encrypted, **167,369,898 bytes**, **verification_status=not_tested**.
- Last recorded successful encrypted restore rehearsal is **2026-12-03 05:57:14 UTC**; it checked 65 tables and 91 storage objects.
- Last Dec 6 recovery rehearsal is still `processing` with no completion.
- **Zero** backups have an `offsite_copied_at` timestamp; independent offsite rehydration and recovery not proved.
- An administrator/MFA-bound `backup_dashboard()` function refuses the direct SQL identity (SQLSTATE 42501); do not bypass it or falsely finalize the processing rehearsal.

## Actual production commercial facts (read-only)
Production master contains one active school, no live billing orders or recorded payment events, no enabled subscription or add-on prices, and one existing plan authorization. Source configuration still disables Paystack live mode, live checkout and self-service applicant activation. **No real-money charge, webhook settlement or refund verification has been executed.**

## Official release controls that remain blocked
1. Same-source synthetic Neon/R2 replay is completed, but application-wide versioned storage namespace and reversible production pointer cutover remain unproven.
2. Actual full-size paid Worker verification CPU/memory/latency not measured.
3. Production storage readers and writers have not been safely migrated to versioned namespace with CAS and rollback.
4. Original ten protected privacy, audit, retention and security table categories lack approved independent immutable escrow and governed identity-bound replay.
5. Measured multi-tenant 72-hour verification with real Worker stages, queue retries and interruption recovery not completed.
6. Latest Nipe backup unverified; no independent offsite copy exists in the recorded evidence.
7. Exact-commit owner release, independent review, protected merge and post-production smoke cannot be signed as technically passing while the above remain open.
8. Real deployed two-stage scheduler acceptance remains unmeasured; staging Cron is intentionally off.

**Controls:** Do not flip the authoritative check booleans merely because the owner granted authorization. Keep the production restore engine fail-closed, live payment modes disabled, and PR #141 draft. The previously approved single-use QA integration was completed; the operator should ensure `BACKUP_INTEGRATED_RESTORE_QA_APPROVED=false`. The project must not be represented as fully disaster-recovery certified or live-payment ready until the missing actual proofs are obtained.

## Additional owner-authorized safeguards: real staging R2 and production backup preflight
- **Staging R2 paired CAS/rollback:** [real-object QA run #47818647774](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47818647774) passed. Two independent synthetic staging objects were uploaded, read back and checked with SHA-256; the local PostgreSQL synthetic pointer moved by CAS, rejected a stale switch, rolled back, and verified the original unchanged. Four pointer audit events and both temporary-object deletions were confirmed with zero cleanup failures. This is real **staging R2 readback** but **not** production Worker or Neon cross-resource cutover.
- **Latest backup release preflight:** draft `scripts/verify-teacher-production-backup-readiness.mjs` now refuses any active school unless its **latest** encrypted completed full backup has a valid SHA-256, current verification, recent and nonexpired status, an offsite copy timestamp after backup completion, a nonempty offsite note, a successful recovery test covering all declared objects and bytes, and no outstanding pending/processing rehearsal on that backup. This is a required release precondition, **not a substitute for a separate provider readback**. Read-only execution against Nipe's real tenant backup metadata returned `0` as expected; no SQL writes or role grants.
- **Production holds unchanged:** Latest Nipe backup still `not_tested`, no offsite copy receipt, prior stalled restore; live Paystack and applicant registration remain disabled. The modified preflight and real staging R2 smoke are tested on the draft PR only. They do not certify remaining production recovery gates.
