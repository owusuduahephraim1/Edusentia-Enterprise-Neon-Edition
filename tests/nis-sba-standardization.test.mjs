import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const read=p=>fs.readFileSync(p,"utf8");
const sql=read("database/pilots/nis-000001-five-component-approved-scopes-workflow-20261211.sql");
const ui=read("frontend/sba-scores.js");
const css=read("frontend/sba-scores.css");
const worker=read("worker/src/sba-scores.ts");
const html=read("frontend/index.html");
const sw=read("frontend/service-worker.js");

test("NIS-only migration is available for existing approved pilot subjects, not all schools",()=>{
  assert.match(sql,/current_database\(\)<>'edusentia_nis_000001'/);
  assert.match(sql,/t\.code='NIS-000001'/);
  assert.match(sql,/v_term constant uuid:='76b04d5e-175d-40ef-90b3-9f55c8c4d0e6'/);
  assert.match(sql,/sc\.tenant_id=v_tenant AND sc\.term_id=v_term/);
  assert.match(sql,/v_source constant uuid:='4609e4b5-fdfa-4e52-a04b-b421cf7059c9'/);
  assert.match(sql,/scheme_id=v_new,component_signature=v_new_sig/);
  assert.match(sql,/approved_by=v_actor,approved_at=now\(\)/);
  assert.match(sql,/public\.sba_five_component_rollout_audit/);
  assert.doesNotMatch(sql,/\bdelete from public\.(assessment_score_entries|subject_results|student_reports)\b/i);
  assert.doesNotMatch(sql,/\bupdate public\.(assessment_score_entries|subject_results|student_reports)\b/i);
});

test("Scheme uses Computing's exact canonical 20,20,40,20,100 and 10,10,20,10,50",()=>{
  for(const [code,max,weight,position] of [
    ["TEST1",20,10,1],["TEST2",20,10,2],["GROUP",40,20,3],
    ["PROJECT",20,10,4],["EXAM",100,50,5]]){
    assert.ok(sql.includes("WHEN '"+code+"' THEN c.maximum_score="+max+
      " AND c.weight="+weight+" AND c.display_order="+position));
  }
  assert.match(sql,/SELECT v_new,ac\.name,ac\.code,ac\.maximum_score,ac\.weight,ac\.display_order,ac\.required/);
  assert.match(sql,/LOCK TABLE public\.subject_results IN SHARE ROW EXCLUSIVE MODE/);
  assert.match(sql,/v_saved_results>0 THEN 'blocked_saved_results'/);
  assert.match(sql,/v_locked_reports>0 THEN 'blocked_locked_reports'/);
  assert.match(sql,/v_scope\.scheme_id IS DISTINCT FROM v_resolved/);
  assert.match(sql,/v_expected IS DISTINCT FROM v_fingerprint/);
});

test("Backend scope transition requires school administrator with MFA and selection limits",()=>{
  assert.match(worker,/action==="school_standardize"\)\&\&ctx\.role!=="system_admin"/);
  assert.match(worker,/payload\.action==="apply"&&ctx\.assuranceLevel<2/);
  assert.match(worker,/selected_scopes\.length>50/);
  assert.match(worker,/public\.sba_standardize_nis_approved_scopes/);
  assert.match(sql,/PERFORM public\.require_sensitive_access\(\)/);
  assert.match(sql,/public\.license_write_allowed\(\)/);
  assert.match(sql,/APPROVE FIVE-COMPONENT SBA/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.sba_standardize_nis_approved_scopes\(jsonb\)/);
  assert.match(sql,/REVOKE ALL ON public\.sba_five_component_rollout_audit FROM PUBLIC,edusentia_worker_runtime/);
});

test("School-admin UI displays individual protected scopes and never auto-selects",()=>{
  assert.match(ui,/role\(\)!=="system_admin"/);
  assert.match(ui,/launchStandardization/);
  assert.match(ui,/blocked_saved_results:"Recorded marks/);
  assert.match(ui,/data-sba-standard-scope/);
  assert.match(ui,/Five-column 50:50 standard .*Computing blueprint/i);
  assert.match(ui,/expected_fingerprint:data\.fingerprint/);
  assert.match(ui,/confirm:"APPROVE FIVE-COMPONENT SBA"/);
  assert.match(ui,/if\(!selected\.length\)/);
  assert.match(ui,/Saved marks are strictly preserved|Existing saved marks remain unchanged/);
  assert.match(css,/sba-standardize-row\.is-protected/);
  assert.doesNotThrow(()=>new Function(ui));
});

test("Host HTML and PWA cache use exact updated five-component SBA assets",()=>{
  for(const content of [html,sw]){
    assert.match(content,/sba-scores\.js\?v=20261211-schoolwide-fivecolumn-v1/);
    assert.match(content,/sba-scores\.css\?v=20261211-schoolwide-fivecolumn-v1/);
  }
});
