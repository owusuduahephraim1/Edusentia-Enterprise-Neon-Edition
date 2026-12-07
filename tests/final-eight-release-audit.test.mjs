import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {assessReleaseEvidence,releaseRequirements} from "../scripts/final-eight-release-audit.mjs";

const original=JSON.parse(fs.readFileSync("docs/BACKUP_RECOVERY_ACCEPTANCE_2026-12-06.json","utf8"));
test("all eight independent release proofs are open and explicit",()=>{
 const result=assessReleaseEvidence(original,{pullRequest:true});
 assert.equal(result.control_count,8);
 assert.equal(result.remaining_count,8);
 assert.equal(result.status,"NO_GO");
 assert.equal(result.production_changed,false);
 assert.ok(result.commercial_activation_open.length>=2);
 for(const check of result.controls){
   assert.equal(check.independently_certified,false);
   assert.equal(check.evidence_fields_present,false);
   assert.ok(check.missing_proof_fields.length>=4,check.key);
 }
});
test("manually changing passed booleans does not certify a live-school rollout",()=>{
 const altered=JSON.parse(JSON.stringify(original));
 for(const k of releaseRequirements)altered.checks[k.key].passed=true;
 const result=assessReleaseEvidence(altered,{pullRequest:false});
 assert.equal(result.remaining_count,8);
 assert.equal(result.status,"NO_GO");
});
test("a fully populated draft PR still cannot self-approve production",()=>{
 const altered=JSON.parse(JSON.stringify(original));
 for(const r of releaseRequirements){
   altered.checks[r.key].passed=true;
   altered.checks[r.key].proof=Object.fromEntries(r.proof.map(k=>[
     k,k.endsWith("_url")?"https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/123456":
       k.endsWith("_sha256")?"a".repeat(64):
       k==="approved_commit_sha"?"a".repeat(40):
       ["original_namespace_preserved"].includes(k)?true:
       ["cpu_ms_p95","cpu_ms_max","peak_memory_bytes","request_count","schools_tested","worst_case_elapsed_hours","successful_verification_fraction","protected_table_count","measured_queue_latency_ms"].includes(k)?(k==="protected_table_count"?10:k==="schools_tested"?2:1):"synthetic-only-not-certified"
   ]));
 }
 const result=assessReleaseEvidence(altered,{pullRequest:true});
 assert.equal(result.status,"NO_GO");
 assert.equal(result.remaining_count,8);
 assert.equal(result.independently_certified,0);
});
test("reject irrelevant GitHub run links and unsafe CPU, memory and SLA claims",()=>{
 const data=JSON.parse(JSON.stringify(original));
 for(const r of releaseRequirements){
   data.checks[r.key].passed=true;
   data.checks[r.key].proof=Object.fromEntries(r.proof.map(k=>[
     k,k.endsWith("_url")?"https://github.com/other/repository/actions/runs/12345":
       k.endsWith("_sha256")?"a".repeat(64):
       k==="approved_commit_sha"?"b".repeat(40):
       k==="protected_table_count"?10:
       k==="schools_tested"?10:
       k==="worst_case_elapsed_hours"?80:
       k==="successful_verification_fraction"?0.99:
       k==="cpu_ms_max"?40000:
       k==="peak_memory_bytes"?140*1024*1024:
       ["cpu_ms_p95","request_count","measured_queue_latency_ms"].includes(k)?1:
       k==="original_namespace_preserved"?true:"fake-reviewer"
   ]));
 }
 const result=assessReleaseEvidence(data,{pullRequest:false});
 assert.equal(result.status,"NO_GO");
 assert.equal(result.remaining_count,8);
 assert.equal(result.independently_certified,0);
 assert.ok(result.controls.find(x=>x.key==="actual_cloudflare_worker_cpu_memory").missing_proof_fields.includes("paid_worker_resource_limits"));
 assert.ok(result.controls.find(x=>x.key==="multischool_72h_load_acceptance").missing_proof_fields.includes("72h_multischool_measured_SLA"));
});
test("the eight controls remain distinct from synthetic platform gate and commercial activation",()=>{
 const keys=releaseRequirements.map(x=>x.key);
 assert.equal(new Set(keys).size,8);
 for(const k of ["nipe_independently_recoverable_offsite_backup",
  "actual_cloudflare_worker_cpu_memory","owner_signed_protected_release"])
   assert.ok(keys.includes(k));
 assert.equal(original.checks.protected_staging_backup_schema_qa.passed,true);
 assert.equal(original.checks.same_authenticated_archive_r2_and_neon_cutover.passed,false);
});
