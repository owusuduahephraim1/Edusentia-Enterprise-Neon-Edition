import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const sql=fs.readFileSync("database/reference-compat/0096_ghana_cass_evidence_register.sql","utf8");
const installer=fs.readFileSync("database/reference-compat/install-operational-parity.sh","utf8");
const worker=fs.readFileSync("worker/src/ghana-standards.ts","utf8");
const api=fs.readFileSync("frontend/api-client.js","utf8");
const ui=fs.readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
const workflow=fs.readFileSync(".github/workflows/ghana-cass-evidence-ci.yml","utf8");

test("new Ghana CASS evidence schema is additive, school-local, and installed after history migration",()=>{
  assert.match(sql,/create table if not exists public\.ghana_cass_evidence_items/);
  assert.match(sql,/create table if not exists public\.ghana_cass_evidence_events/);
  assert.match(sql,/tenant_id uuid not null references app\.tenants\(id\)/);
  assert.match(sql,/student_id uuid not null references public\.students\(id\)/);
  assert.match(sql,/exam_year integer not null default 2027 check \(exam_year = 2027\)/);
  assert.match(installer,/reconcile_once_recorded "0096_ghana_cass_evidence_register"/);
  assert.ok(installer.indexOf('"0096_ghana_cass_evidence_register"')>installer.indexOf('"0095_ghana_candidate_local_history"'));
  assert.doesNotMatch(sql,/\b(?:drop table|truncate table|update public\.student_reports|update public\.subject_results)\b/i);
});
test("append-only evidence history and per-row version guard prevent silent correction or deletion",()=>{
  assert.match(sql,/create or replace trigger ghana_cass_event_immutability/);
  assert.match(sql,/before update or delete on public\.ghana_cass_evidence_events/);
  assert.match(sql,/for update/);
  assert.match(sql,/v_row\.revision<>v_rev/);
  assert.match(sql,/Evidence changed in another session/);
  assert.match(sql,/Revision requires an explanation of 10 to 300 characters/);
  assert.match(sql,/previous_snapshot,next_snapshot/);
  assert.match(sql,/case when v_action in \('return','revise'\) then v_reason/);
});
test("read and write SQL entrypoints are MFA-scoped, role-separated, and Worker-only",()=>{
  for(const key of ["app.current_tenant_id()","app.current_aal()<2","app.current_user_id()",
    "public.require_sensitive_access()","public.require_license_feature('core_records')",
    "public.can_view_student_history"])assert.ok(sql.includes(key),key);
  assert.match(sql,/v_role<>'system_admin'/);
  assert.match(sql,/v_role<>'principal'/);
  assert.match(sql,/v_row\.created_by=v_actor/);
  assert.match(sql,/from edusentia_worker_runtime/);
  assert.match(sql,/to edusentia_worker_runtime/);
  assert.match(sql,/enable row level security/);
  assert.match(sql,/where e\.tenant_id=v_tenant/);
});
test("WAEC portal acknowledgement is always a school claim, never verified by this module",()=>{
  assert.match(sql,/portal_claim/);
  assert.match(sql,/previous_school_cass/);
  assert.match(sql,/transfer_authorisation/);
  assert.match(sql,/waec_portal_verified',false/);
  assert.match(sql,/official_eligibility','not_determined'/);
  assert.doesNotMatch(sql,/external examination score|set\s+total_score|set\s+raw_score/i);
});
test("the API and Academic History UI offer on-demand protected review and controlled actions",()=>{
  assert.match(worker,/path==="\/api\/ghana\/cass-evidence"/);
  assert.match(worker,/ctx\.assuranceLevel<2/);
  assert.match(worker,/public\.ghana_cass_evidence_list/);
  assert.match(worker,/public\.ghana_cass_evidence_action/);
  assert.match(worker,/ghana\.cass_evidence\.viewed/);
  assert.match(api,/ghanaCassEvidence:/);
  assert.match(api,/ghanaCassEvidenceAction:/);
  assert.match(ui,/async function renderGhanaCassEvidencePanel\(studentId\)/);
  assert.match(ui,/canReviewGhanaCass/);
  assert.match(ui,/ghanaCassFormLevel/);
  assert.match(ui,/data-cass-review/);
  assert.match(ui,/data-cass-return/);
  assert.match(ui,/data-cass-submit/);
  assert.match(ui,/correction|corrected|revised/i);
});
test("real PostgreSQL synthetic migration tests exercise the actual SQL",()=>{
  assert.match(workflow,/postgres:17-alpine/);
  assert.match(workflow,/ghana-cass-postgres-base\.sql/);
  assert.match(workflow,/ghana-cass-postgres-rpc-test\.sql/);
  assert.match(workflow,/database\/reference-compat\/0096_ghana_cass_evidence_register\.sql/);
  assert.match(workflow,/No live Neon/);
});


test("Stage 3 denies shared school DB contexts and performs read-only migration preflight",()=>{
  const before=fs.readFileSync("database/reference-compat/verify-ghana-stage3-before-readonly.sql","utf8");
  const after=fs.readFileSync("database/reference-compat/verify-ghana-stage3-after-readonly.sql","utf8");
  const boundary=fs.readFileSync("tests/fixtures/ghana-stage3-tenant-boundary-test.sql","utf8");
  assert.equal((sql.match(/\(select count\(\*\) from app\.tenants\)<>1/g)||[]).length,2);
  assert.match(before,/begin transaction read only/);
  assert.match(after,/begin transaction read only/);
  assert.match(before,/Stage 3 preflight refused shared school database/);
  assert.match(after,/ghana_cass_event_immutability/);
  assert.match(boundary,/ghana_candidate_local_assessment_index/);
  assert.match(boundary,/ghana_cass_evidence_list/);
  assert.match(boundary,/ghana_cass_evidence_action/);
  assert.match(boundary,/rollback;/);
  assert.match(workflow,/ghana-stage3-tenant-boundary-test\.sql/);
  assert.match(workflow,/verify-ghana-stage3-before-readonly\.sql/);
  assert.match(workflow,/verify-ghana-stage3-after-readonly\.sql/);
});
test("audited student history reads use the certified Neon four-argument audit function",()=>{
  const audit=fs.readFileSync("database/migrations/0006_audit_storage_security.sql","utf8");
  const grants=fs.readFileSync("database/runtime-role.sql","utf8");
  assert.match(audit,/function audit\.record_auth_event\(p_tenant uuid,p_actor uuid,p_action text,p_metadata jsonb\)/);
  assert.match(grants,/grant execute on function audit\.record_auth_event\(uuid,uuid,text,jsonb\) to edusentia_worker_runtime/);
  assert.match(worker,/audit\.record_auth_event\(\$1::uuid,\$2::uuid,\$3,\$4::jsonb\)/);
});


test("CASS defaults off and needs documented school policy and approval before access",()=>{
  const source=fs.readFileSync("worker/src/ghana-standards.ts","utf8");
  const front=fs.readFileSync("frontend/ghana-standards.js","utf8");
  const postgres=fs.readFileSync("tests/fixtures/ghana-cass-postgres-rpc-test.sql","utf8");
  assert.match(source,/cassPilot:\{enabled:false,policyReference:"",approvalReference:""\}/);
  assert.match(source,/pilot\.enabled===true/);
  assert.match(source,/pilot\.policyReference,120/);
  assert.match(source,/pilot\.approvalReference,120/);
  assert.match(source,/cass_not_activated/);
  assert.match(source,/ctx\.assuranceLevel<2/);
  assert.equal((sql.match(/School CASS evidence pilot is not activated/g)||[]).length,2);
  assert.equal((sql.match(/'cassPilot'->>'enabled'='true'/g)||[]).length,2);
  assert.match(front,/name="cassPilotEnabled"/);
  assert.match(front,/cassPolicyReference/);
  assert.match(front,/cassApprovalReference/);
  assert.match(ui,/cassPilot\.enabled===true/);
  assert.match(ui,/WASSCE 2027 school evidence activation/);
  assert.match(postgres,/disabled school CASS pilot permitted a write/);
  assert.match(postgres,/no documented retention policy could read CASS/);
});
