import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("database/reference-compat/0105_universal_five_component_sba.sql");
const worker=read("worker/src/sba-scores.ts");
const ui=read("frontend/sba-scores.js");
const installer=read("database/reference-compat/install-operational-parity.sh");

test("Same five raw maximums and 50/50 contribution for every school",()=>{
 for(const [code,max,weight,order] of [
   ["TEST1",20,10,1],["TEST2",20,10,2],["GROUP",40,20,3],
   ["PROJECT",20,10,4],["EXAM",100,50,5]]){
  assert.match(sql,new RegExp("'"+code+"',"+max+","+weight+","+order+",true"));
 }
 assert.match(sql,/Edusentia SBA 50:50 Five-Component Default/);
 assert.match(sql,/NOT EXISTS\(SELECT 1 FROM public\.subject_results\)/);
 assert.match(sql,/NOT EXISTS\(SELECT 1 FROM public\.sba_entry_scopes\)/);
 assert.match(installer,/run_once "0105_universal_five_component_sba"/);
 assert.doesNotMatch(sql,/edusentia_nis_000001|NIS-000001|4609e4b5-fdfa/);
});

test("Apply is school-scoped, MFA protected, atomic and does not rewrite results",()=>{
 assert.match(sql,/app\.current_tenant_id\(\)/);
 assert.match(sql,/auth\.uid\(\)/);
 assert.match(sql,/public\.current_app_role\(\)::text<>'system_admin'/);
 assert.match(sql,/PERFORM public\.require_sensitive_access\(\)/);
 assert.match(sql,/public\.license_write_allowed\(\)/);
 assert.match(sql,/LOCK TABLE public\.subject_results IN SHARE ROW EXCLUSIVE MODE/);
 assert.match(sql,/v_saved>0 THEN 'blocked_saved_results'/);
 assert.match(sql,/v_locked>0 THEN 'blocked_locked_reports'/);
 assert.match(sql,/v_submitted>0 THEN 'blocked_submitted_scores'/);
 assert.match(sql,/v_item->>'class_id'/);
 assert.match(sql,/v_fingerprint/);
 assert.match(sql,/APPROVE FIVE-COMPONENT SBA/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.sba_standardize_school_scopes\(jsonb\) FROM PUBLIC/);
 assert.match(sql,/REVOKE ALL ON public\.sba_universal_standard_audit FROM PUBLIC,edusentia_worker_runtime/);
 assert.doesNotMatch(sql,/\b(?:delete\s+from|update)\s+public\.(?:subject_results|assessment_score_entries|student_reports)\b/i);
});
test("Universal API applies to all schools, retains NIS legacy endpoint and requires MFA",()=>{
 assert.match(worker,/\["\/api\/sba\/school-standardize","school_standardize"\]/);
 assert.match(worker,/action==="school_standardize"\)\&\&ctx\.role/);
 assert.match(worker,/ctx\.assuranceLevel<2/);
 assert.match(worker,/selected_scopes\.length>50/);
 assert.match(worker,/public\.sba_standardize_school_scopes/);
 assert.match(worker,/public\.sba_standardize_nis_approved_scopes/);
});
test("UI previews actual scheme, rejects two-component approvals and uses all-class rollout",()=>{
 assert.match(ui,/isFiveColumnScheme\(preview\?\.components\)/);
 assert.match(ui,/school-standardize/);
 assert.match(ui,/term_id:state\.term/);
 assert.match(ui,/data-sba-standard-scope/);
 assert.match(ui,/blocked_saved_results/);
 assert.match(ui,/TEST1, TEST2, GROUP, PROJECT and EXAM/);
 assert.match(ui,/SBA 50:50 Pilot/);
 assert.doesNotThrow(()=>new Function(ui));
});
