import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const sql=readFileSync("database/reference-compat/0094_ghana_multilevel_shs.sql","utf8");
const original=readFileSync("database/reference-compat/0054_shs_operational_parity.sql","utf8");
const installer=readFileSync("database/reference-compat/install-operational-parity.sh","utf8");
const front=readFileSync("frontend/tenant-institution-academics-v1.js","utf8");
const gh=readFileSync("worker/src/ghana-standards.ts","utf8");
const client=readFileSync("frontend/api-client.js","utf8");
const ui=readFileSync("frontend/ghana-standards.js","utf8");
test("legacy SHS workflows remain unchanged for existing senior-high schools",()=>{
  assert.match(original,/coalesce\(institution,'basic_jhs'\) <> 'senior_high' then/);
  assert.match(sql,/coalesce\(institution,'basic_jhs'\) <> 'senior_high' or not public\.ghana_shs_profile_enabled\(\) then/);
  assert.equal(sql.split("or not public.ghana_shs_profile_enabled() then").length-1,3);
  for(const entity of ["neon_shs_academic_console","neon_shs_academic_insert","neon_shs_academic_remove"]){
    assert.match(sql,new RegExp("create or replace function public\\."+entity+"\\("));
  }
  assert.match(sql,/public\.license_read_allowed\(\)/);
  assert.match(sql,/public\.license_write_allowed\(\)/);
  assert.match(sql,/public\.current_app_role\(\)::text not in \('system_admin','principal'\)/);
});
test("only the registered institution type enables SHS",()=>{
  assert.ok(sql.includes("t.institution_type='senior_high'"));
  assert.ok(!sql.includes("t.settings->'ghana_standards'"));
  assert.ok(installer.includes('0130_school_type_boundary'));
  assert.doesNotMatch(front,/ghana_standards|EDS_MASTER_CONFIG/);
  assert.ok(gh.includes('registeredType(sql,ctx)'));
  assert.ok(ui.includes('levelsForSchool()'));
});
test("school leadership can compare live subjects and scoring schemes before policy alignment",()=>{
  assert.match(gh,/path==="\/api\/ghana\/academic-alignment"/);
  assert.match(gh,/public\.ghana_live_academic_alignment\(\)/);
  assert.match(sql,/public\.ghana_live_academic_alignment\(\)/);
  assert.match(sql,/from public\.subjects/);
  assert.match(sql,/from public\.assessment_schemes/);
  assert.match(sql,/from public\.assessment_components/);
  assert.match(sql,/app\.current_tenant_id\(\) is null/);
  assert.match(sql,/public\.current_app_role\(\)::text not in \('system_admin','principal'\)/);
  assert.match(sql,/revoke all on function public\.ghana_live_academic_alignment\(\) from public/);
  assert.match(sql,/grant execute on function public\.ghana_live_academic_alignment\(\) to edusentia_worker_runtime/);
  assert.match(client,/ghanaAcademicAlignment:\(\)=>request\("\/api\/ghana\/academic-alignment"\)/);
  assert.match(ui,/function liveAssessmentSchemes\(\)/);
  assert.match(ui,/const subjects=academicAlignment\.subjects\|\|\[\]/);
  assert.match(ui,/liveAssessmentSchemes\(\)\+'<\/section>'/);
});
test("Ghana profile updates do not change registered SHS eligibility",()=>{
  assert.match(ui,/P\.state\.boot\.tenant\.settings\.ghana_standards=profile/);
  assert.match(front,/institutionType\(\)==="senior_high"/);
  assert.doesNotMatch(sql,/drop table|truncate table/i);
  // Original SHS removal operations remain available under their existing guards.
  assert.match(sql,/delete from public\.academic_programmes p/);
  assert.match(sql,/if public\.current_app_role\(\)::text not in \('system_admin','principal'\)/);
});

test("live assessment alignment compares individual components, not merely titles",()=>{
  assert.match(ui,/function componentSignature\(components\)/);
  assert.match(ui,/componentSignature\(p\.components\)===signature/);
  assert.match(ui,/Component names or weights differ from recorded policy/);
  assert.match(ui,/Component weights match a draft policy; review pending/);
  assert.match(ui,/academic year or subject/);
});

test("older academic alignment APIs cannot produce misleading curriculum readiness claims",()=>{
  assert.match(ui,/includes\("certified academic records"\)/);
  assert.match(ui,/alignment:\{subjects:\[\],schemes:\[\],unavailable:true\}/);
  assert.match(ui,/Live subject alignment temporarily unavailable/);
  assert.match(ui,/certified academic comparison is not available yet/);
});
