// Read-only, automated release-closure matrix for the eight remaining hard gates.
// A successful synthetic test or manually flipped boolean does NOT certify
// production: every positive claim needs a matching independently reviewable proof.
import assert from "node:assert/strict";
import fs from "node:fs";

export const releaseRequirements=Object.freeze([
  {key:"same_authenticated_archive_r2_and_neon_cutover",category:"recovery",proof:[
    "same_source_archive_sha256","isolated_neon_replay_run_url",
    "private_r2_readback_run_url","cutover_and_rollback_run_url"
  ],next:"Restore one encrypted archive into pristine isolated cloud Neon and R2, prove coordinated cutover and rollback"},
  {key:"actual_cloudflare_worker_cpu_memory",category:"performance",proof:[
    "staging_worker_load_run_url","cpu_ms_p95","cpu_ms_max",
    "peak_memory_bytes","request_count"
  ],next:"Measure actual full-workload staging Worker CPU, memory and failures against configured limits"},
  {key:"production_r2_namespace_routing_and_rollback",category:"cutover",proof:[
    "versioned_namespace_test_run_url","cas_conflict_test_run_url",
    "rollback_test_run_url","original_namespace_preserved"
  ],next:"Prove versioned object routing with compare-and-swap, safe rollback and no loss of original objects"},
  {key:"privacy_and_audit_tables_controlled_restore",category:"privacy",proof:[
    "protected_table_count","immutable_evidence_escrow_run_url",
    "retention_policy_review_reference","identity_authorization_test_run_url"
  ],next:"Approve ten-table privacy/retention disposition and verify immutable independent archive plus authorized cloud recovery"},
  {key:"multischool_72h_load_acceptance",category:"capacity",proof:[
    "staging_multischool_run_url","schools_tested",
    "worst_case_elapsed_hours","successful_verification_fraction"
  ],next:"Complete measured multi-tenant backup verification with retries and headroom under the 72-hour objective"},
  {key:"nipe_independently_recoverable_offsite_backup",category:"live_data",proof:[
    "authorized_owner_read_access_reference","backup_sha256",
    "independent_isolated_restore_run_url","private_object_readback_run_url"
  ],next:"With authorized access, independently restore the latest Nipe backup into a fresh isolated target without modifying the live tenant"},
  {key:"owner_signed_protected_release",category:"authorization",proof:[
    "owner_release_approval_reference","approved_commit_sha",
    "protected_pr_merge_reference","post_deploy_smoke_run_url"
  ],next:"After all independent proofs, approve the exact commit and complete protected production deployment and post-release checks"},
  {key:"staging_two_stage_scheduler_runtime_load_test",category:"scheduler",proof:[
    "actual_worker_queue_run_url","interruption_resume_run_url",
    "retry_exhaustion_run_url","measured_queue_latency_ms"
  ],next:"Exercise real staging Worker 2-stage queue, lease recovery, retry exhaustion and telemetry"}
]);
const ASSESSMENT_FILE="docs/BACKUP_RECOVERY_ACCEPTANCE_2026-12-06.json";
const evidenceRegex=/^https:\/\/github\.com\/owusuduahephraim1\/Edusentia-Enterprise-Neon-Edition\/actions\/runs\/[0-9]+$/;
function proofReady(key,proof){
  if(typeof proof==="number")return Number.isFinite(proof)&&proof>=0;
  if(typeof proof==="boolean")return proof===true;
  if(typeof proof!=="string"||!proof.trim())return false;
  if(key.endsWith("_url"))return evidenceRegex.test(proof);
  if(key.endsWith("_sha256"))return /^[a-f0-9]{64}$/.test(proof);
  if(key==="approved_commit_sha")return /^[a-f0-9]{40}$/.test(proof);
  return proof.trim().length>4;
}
export function assessReleaseEvidence(data,{pullRequest=true}={}){
  assert.ok(data&&typeof data==="object"&&data.checks,"Missing release evidence");
  const checks=releaseRequirements.map(r=>{
    const e=data.checks[r.key];
    assert.ok(e&&typeof e.passed==="boolean","Missing explicit release check: "+r.key);
    assert.ok(typeof e.evidence==="string"&&e.evidence.length>=15,
      "Missing independent release evidence context: "+r.key);
    const proof=e.proof&&typeof e.proof==="object"?e.proof:{};
    const missing=r.proof.filter(k=>!proofReady(k,proof[k]));
    // Numbers and links are never independently certified by a code-only
    // checklist. Reject invalid bounds before human verification.
    if(r.key==="privacy_and_audit_tables_controlled_restore"&&proof.protected_table_count!==10)
      missing.push("protected_table_count_exactly_10");
    if(r.key==="actual_cloudflare_worker_cpu_memory"&&
       (!(Number(proof.cpu_ms_max)>0)||proof.cpu_ms_max>30000||
        !(Number(proof.peak_memory_bytes)>0)||proof.peak_memory_bytes>128*1024*1024))
      missing.push("paid_worker_resource_limits");
    if(r.key==="multischool_72h_load_acceptance"&&
       (!(Number(proof.schools_tested)>=2)||!(Number(proof.worst_case_elapsed_hours)>0)||
        proof.worst_case_elapsed_hours>72||proof.successful_verification_fraction!==1))
      missing.push("72h_multischool_measured_SLA");
    const evidenceFieldsPresent=e.passed===true&&missing.length===0&&!pullRequest;
    // Independent reviewers must still validate real GitHub runs, backup
    // identity, resource telemetry and owner-signed approval.
    return {key:r.key,category:r.category,claimed_passed:e.passed,
      evidence_fields_present:evidenceFieldsPresent,
      independently_certified:false,missing_proof_fields:[...new Set(missing)],
      next:r.next,evidence:e.evidence};
  });
  const awaiting=checks.filter(x=>!x.evidence_fields_present);
  const commercial=data.commercial_flags||{};
  const commercial_open=[
    commercial.PAYSTACK_MODE!=="live"?"Live Paystack provisioning, settlement and failure/reversal acceptance":"",
    commercial.BILLING_CHECKOUT_ENABLED!=="true"?"Verified school plan checkout and payment webhook recovery":"",
    commercial.SCHOOL_APPLICANT_LOGIN_ENABLED!=="true"?"School registration, approval, sign-in and paid activation end to end":""
  ].filter(Boolean);
  return {status:awaiting.length?"NO_GO":"PENDING_INDEPENDENT_REVIEW",
    release_scope:pullRequest?"draft_pr_nonproduction":"final_release_evidence_review",
    production_changed:false,control_count:checks.length,
    structured_evidence_complete:checks.length-awaiting.length,
    independently_certified:0,
    remaining_count:awaiting.length,controls:checks,commercial_activation_open:commercial_open,
    next_action:"Complete missing measured proofs and independent authorization; never infer GO from an all-green CI suite"};
}
const current=process.argv[1]&&import.meta.url===new URL("file://"+process.argv[1]).href;
if(current){
  const d=JSON.parse(fs.readFileSync(ASSESSMENT_FILE,"utf8"));
  const result=assessReleaseEvidence(d,{pullRequest:process.env.GITHUB_EVENT_NAME==="pull_request"||
    process.argv.includes("--pull-request")});
  if(process.argv.includes("--write-report")){
    const i=process.argv.indexOf("--write-report");
    const target=process.argv[i+1];
    assert.ok(target&&target.endsWith(".json"),"JSON report path required");
    fs.writeFileSync(target,JSON.stringify(result,null,2)+"\n",{flag:"w"});
  }
  console.log(JSON.stringify({status:result.status,
    structured_evidence_complete:result.structured_evidence_complete,
    independently_certified:result.independently_certified,
    remaining_count:result.remaining_count,
    missing:result.controls.filter(x=>!x.evidence_fields_present).map(x=>x.key),
    commercial_activation_open:result.commercial_activation_open,
    production_changed:false}));
  if(process.argv.includes("--expect-no-go"))
    assert.equal(result.status,"NO_GO","Release evidence unexpectedly claimed ready");
  else if(result.status!=="PENDING_INDEPENDENT_REVIEW")
    process.exitCode=2;
}
