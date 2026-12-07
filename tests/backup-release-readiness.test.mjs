import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync,execFileSync} from "node:child_process";
import fs from "node:fs";

test("official backup recovery release refuses production while required real proofs are missing",()=>{
  const out=JSON.parse(execFileSync(process.execPath,["scripts/backup-release-readiness.mjs","--expect-blocked"],{encoding:"utf8"}));
  assert.equal(out.decision,"NO_GO");
  assert.equal(out.production_changed,false);
  assert.equal(out.unsafeConfig,false);
  assert.equal(out.checked,18);
  assert.ok(!out.remaining.includes("resumable_checkpoint_resume_and_retry_exhaustion_qa"));
  assert.ok(!out.remaining.includes("explicit_mfa_legacy_reconciliation_qa"));
  assert.ok(out.remaining.includes("actual_cloudflare_worker_cpu_memory"));
  assert.ok(!out.remaining.includes("protected_staging_backup_schema_qa"));
  assert.ok(out.passed>=10,"Protected staging SQL certification must count as verified");
  assert.ok(out.remaining.includes("same_authenticated_archive_r2_and_neon_cutover"));
  assert.ok(out.remaining.includes("nipe_independently_recoverable_offsite_backup"));
  assert.ok(out.remaining.includes("owner_signed_protected_release"));
  assert.ok(out.remaining.includes("privacy_and_audit_tables_controlled_restore"));
});

test("normal readiness assessment cannot succeed without live recovery acceptance",()=>{
  const p=spawnSync(process.execPath,["scripts/backup-release-readiness.mjs"],{encoding:"utf8"});
  assert.equal(p.status,2);
  assert.equal(JSON.parse(p.stdout).decision,"NO_GO");
});

test("QA batch optimization, paid plan and older R2 success do not override production safety gate",()=>{
  const m=JSON.parse(fs.readFileSync("docs/BACKUP_RECOVERY_ACCEPTANCE_2026-12-06.json","utf8"));
  assert.equal(m.checks.workers_paid_active.passed,true);
  assert.equal(m.checks.qa_archive_sha_bound_to_neon.passed,true);
  assert.equal(m.checks.verified_r2_archive_93_objects.passed,true);
  assert.equal(m.checks.verified_r2_archive_93_objects.uploaded_objects,93);
  assert.equal(m.checks.verified_r2_archive_93_objects.checksum_verified_objects,93);
  assert.equal(m.checks.verified_r2_archive_93_objects.cleanup_objects,93);
  assert.equal(m.checks.verified_r2_archive_93_objects.cleanup_failed,0);
  assert.equal(m.checks.qa_r2_cleanup_fail_closed.passed,true);
  assert.equal(m.checks.qa_r2_cleanup_fail_closed.objects_deleted,93);
  assert.equal(m.checks.qa_r2_cleanup_fail_closed.cleanup_failed,0);
  assert.equal(m.checks.same_authenticated_archive_r2_and_neon_cutover.passed,false);
  assert.equal(m.checks.staging_two_stage_scheduler_runtime_load_test.passed,false);
  const c=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.equal(c.vars.PAYSTACK_MODE,"disabled");
  assert.equal(c.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.notEqual(c.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
  assert.equal(c.env.staging.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,"2");
  assert.equal(c.env.staging.triggers.crons.length,0);
});
