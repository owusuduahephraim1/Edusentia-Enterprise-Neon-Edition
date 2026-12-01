import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const migration=readFileSync("database/reference-compat/0095_ghana_candidate_local_history.sql","utf8");
const installer=readFileSync("database/reference-compat/install-operational-parity.sh","utf8");
const worker=readFileSync("worker/src/ghana-standards.ts","utf8");
const client=readFileSync("frontend/api-client.js","utf8");
const ui=readFileSync("frontend/parity-enterprise-workspaces.js","utf8");

test("a versioned additive migration installs after Ghana 0094 on isolated school tenants",()=>{
  assert.match(migration,/begin;/);
  assert.match(migration,/create or replace function public\.ghana_candidate_local_assessment_index\(target_student_id uuid\)/);
  assert.match(migration,/insert into app\.schema_migrations\(version\)/);
  assert.match(migration,/0095_ghana_candidate_local_history/);
  assert.match(installer,/reconcile_once_recorded "0095_ghana_candidate_local_history"/);
  assert.ok(installer.indexOf('"0095_ghana_candidate_local_history"')>installer.indexOf('"0094_ghana_multilevel_shs"'));
  assert.doesNotMatch(migration,/\b(?:drop|truncate|alter\s+table|update\s+public\.student_reports|delete\s+from\s+public\.student_reports)\b/i);
});

test("secure Neon SQL index denies unauthenticated cross-tenant and non-MFA access",()=>{
  assert.match(migration,/auth\.uid\(\) is null/);
  assert.match(migration,/auth\.uid\(\) is distinct from app\.current_user_id\(\)/);
  assert.match(migration,/app\.current_tenant_id\(\) is null/);
  assert.match(migration,/public\.current_app_role\(\)::text not in \('system_admin','principal'\)/);
  assert.match(migration,/app\.current_aal\(\) < 2/);
  assert.match(migration,/public\.require_sensitive_access\(\)/);
  assert.match(migration,/public\.can_view_student_history\(target_student_id\)/);
  assert.match(migration,/public\.license_read_allowed\(\)/);
  assert.match(migration,/public\.require_license_feature\('core_records'\)/);
  assert.match(migration,/revoke all on function public\.ghana_candidate_local_assessment_index\(uuid\) from public/);
  assert.match(migration,/grant execute on function public\.ghana_candidate_local_assessment_index\(uuid\) to edusentia_worker_runtime/);
});

test("read-only history uses the certified academic tables, includes historical periods and caps results",()=>{
  for(const table of ["enrollments","student_reports","terms","academic_years","classes","subject_results","subjects","assessment_score_entries","assessment_components"])
    assert.ok(migration.includes("public."+table),table);
  assert.doesNotMatch(migration,/t\.is_active\s*=\s*true|y\.is_active\s*=\s*true/);
  assert.match(migration,/limit 201/);
  assert.match(migration,/v_truncated := jsonb_array_length\(v_records\) > 200/);
  assert.match(migration,/v_records := v_records - 200/);
  assert.match(migration,/assessment_components_recorded/);
  assert.match(migration,/assessment_components_expected/);
  assert.match(migration,/waec_portal_verified','false'|waec_portal_verified',false/);
  assert.match(migration,/official_eligibility','not_determined/);
  assert.doesNotMatch(migration,/\b(?:first_name|last_name|admission_no|date_of_birth|raw_score|weighted_score|total_score)\b/);
});

test("archived learners remain available only to authorised school-history viewers",()=>{
  assert.match(migration,/Archived learners remain visible to authorised leaders/);
  assert.match(migration,/where s\.id=target_student_id/);
  assert.doesNotMatch(migration,/where s\.id=target_student_id and s\.deleted_at is null/);
});
test("protected read and its audit record share a single tenant transaction",()=>{
  const start=worker.indexOf('if(request.method==="GET"&&path==="/api/ghana/candidate-local-index")');
  const end=worker.indexOf('if((request.method==="GET"||request.method==="POST")&&path==="/api/ghana/cass-evidence")',start);
  assert.ok(start>0&&end>start);
  const block=worker.slice(start,end);
  assert.equal(block.split("await tenantTx<any[]>").length-1,1);
  assert.match(block,/ghana\.candidate_history\.viewed/);
  assert.match(block,/audit\.record_auth_event/);
});
test("the Worker authenticates and audits an individual history request without exposing personal result rows",()=>{
  assert.match(worker,/path==="\/api\/ghana\/candidate-local-index"/);
  assert.match(worker,/ctx\.assuranceLevel<2/);
  assert.match(worker,/student_id/);
  assert.match(worker,/public\.ghana_candidate_local_assessment_index\(/);
  assert.match(worker,/ghana\.candidate_history\.viewed/);
  assert.match(worker,/Not WAEC|not proof of WAEC CASS/i);
  assert.match(client,/ghanaCandidateLocalIndex:\(studentId\)=>request\("/);
  assert.match(client,/encodeURIComponent\(studentId\)/);
});

test("student history supplies school selection and on-demand, role-limited review with no automatic WAEC claim",()=>{
  assert.match(ui,/async function renderHistory\(\)/);
  assert.match(ui,/local\.history\.studentId/);
  assert.match(ui,/const canReviewGhanaHistory=Boolean\(selected\)&&\["system_admin","principal"\]\.includes\(role\(\)\)/);
  assert.match(ui,/ghanaCandidateReview/);
  assert.match(ui,/addEventListener\("click",async event=>/);
  assert.match(ui,/api\(\)\.ghanaCandidateLocalIndex\(selected\)/);
  assert.match(ui,/NOT WAEC-confirmed continuous assessment scores/);
  assert.match(ui,/waec_portal_verified|do not prove WAEC portal uploads/i);
  assert.match(ui,/esc\(x\.subject_name\|\|x\.subject_code/);
});


test("candidate academic history fails closed if database has multiple school tenants",()=>{
  assert.match(migration,/\(select count\(\*\) from app\.tenants\)<>1/);
  assert.match(migration,/where id=app\.current_tenant_id\(\)/);
  assert.match(migration,/School database boundary could not be verified/);
});
