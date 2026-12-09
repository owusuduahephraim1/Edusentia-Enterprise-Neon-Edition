// Read-only release evidence assessment. It cannot deploy, merge or update flags.
import fs from "node:fs";
import assert from "node:assert/strict";
const status=JSON.parse(fs.readFileSync("docs/BACKUP_RECOVERY_ACCEPTANCE_2026-12-06.json","utf8"));
const wrangler=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const restore=fs.readFileSync("worker/src/restore-service.ts","utf8");
const checks=status.checks||{};
const required=[
  "workers_paid_active",
  "staging_worker_cpu_binding",
  "verified_r2_archive_93_objects",
  "qa_r2_cleanup_fail_closed",
  "protected_staging_backup_schema_qa",
  "qa_atomic_neon_54_table_replay",
  "qa_archive_sha_bound_to_neon",
  "qa_shadow_cas_rollback",
  "resumable_checkpoint_resume_and_retry_exhaustion_qa",
  "explicit_mfa_legacy_reconciliation_qa",
  "staging_two_stage_scheduler_runtime_load_test",
  "same_authenticated_archive_r2_and_neon_cutover",
  "actual_cloudflare_worker_cpu_memory",
  "production_r2_namespace_routing_and_rollback",
  "privacy_and_audit_tables_controlled_restore",
  "multischool_72h_load_acceptance",
  "nipe_independently_recoverable_offsite_backup",
  "owner_signed_protected_release"
];
for(const key of required){
  assert.ok(Object.hasOwn(checks,key),"Missing mandatory independent recovery proof: "+key);
  assert.equal(typeof checks[key].passed,"boolean","Invalid release proof status: "+key);
  assert.ok(typeof checks[key].evidence==="string"&&checks[key].evidence.length>10,
    "Missing evidence context: "+key);
}
// Do not treat a CI success banner as proof of safe R2 cleanup: a zero
// cleanup-failure receipt and full 93-object deletion are mandatory.
assert.equal(checks.verified_r2_archive_93_objects.uploaded_objects,93,
  "Synthetic R2 object upload receipt incomplete");
assert.equal(checks.verified_r2_archive_93_objects.checksum_verified_objects,93,
  "Synthetic R2 object readback receipt incomplete");
assert.equal(checks.verified_r2_archive_93_objects.cleanup_objects,93,
  "Synthetic R2 cleanup receipt incomplete");
assert.equal(checks.verified_r2_archive_93_objects.cleanup_failed,0,
  "Synthetic R2 cleanup reported unremoved objects");
assert.equal(checks.qa_r2_cleanup_fail_closed.objects_deleted,93,
  "Independent QA R2 cleanup receipt incomplete");
assert.equal(checks.qa_r2_cleanup_fail_closed.cleanup_failed,0,
  "QA R2 cleanup evidence reports residual objects");
const outstanding=required.filter(k=>checks[k].passed!==true);
const unsafeConfig=[
  wrangler.vars?.PAYSTACK_MODE!=="disabled",
  wrangler.vars?.PAYSTACK_LIVE_APPROVED!=="false",
  wrangler.vars?.BILLING_CHECKOUT_ENABLED!=="false",
  wrangler.vars?.SCHOOL_APPLICANT_LOGIN_ENABLED==="true",
  wrangler.env?.staging?.vars?.PAYSTACK_MODE!=="disabled",
  wrangler.env?.staging?.triggers?.crons?.length!==0,
  wrangler.vars?.BACKUP_VERIFY_STAGE_BATCH_STAGING!==undefined,
  wrangler.vars?.BACKUP_ASYNC_VERIFY_ENABLED==="true",
  !/const CERTIFIED_ISOLATED_RESTORE_ENGINE=false;/.test(restore)
].some(Boolean);
const decision=outstanding.length===0&&!unsafeConfig?"PENDING_INDEPENDENT_RELEASE_AUTHORIZATION":"NO_GO";
const result={decision,production_changed:false,checked:required.length,
  passed:required.length-outstanding.length,remaining:outstanding,unsafeConfig,
  note:"Advisory evidence gate; never substitutes for GitHub branch protection, live telemetry, verified rollback or signed owner approval."};
console.log(JSON.stringify(result));
if(process.argv.includes("--expect-blocked")){
  assert.equal(decision,"NO_GO","Unexpected production GO while mandatory evidence is open");
}else process.exitCode=2;
