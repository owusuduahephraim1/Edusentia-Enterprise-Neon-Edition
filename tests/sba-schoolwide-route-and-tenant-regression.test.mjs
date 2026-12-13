import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read=p=>fs.readFileSync(p,"utf8");
const worker=read("worker/src/sba-scores.ts");
const ui=read("frontend/sba-scores.js");
const index=read("frontend/index.html");
const sw=read("frontend/service-worker.js");
const sql=read("database/reference-compat/0105_universal_five_component_sba.sql");
const install=read("database/reference-compat/install-operational-parity.sh");

test("the actual school-wide button endpoint resolves to the universal MFA-protected RPC",()=>{
 assert.match(ui,/call\("school-standardize",\{action:"preview",term_id:state\.term\}\)/);
 assert.match(ui,/call\("school-standardize",\{action:"apply",term_id:state\.term/);
 assert.match(worker,/\["\/api\/sba\/school-standardize","school_standardize"\]/);
 assert.match(worker,/action==="standardize"\|\|action==="school_standardize"/);
 assert.match(worker,/action==="school_standardize"&&!ID\.test\(String\(payload\.term_id/);
 assert.match(worker,/payload\.action==="apply"&&ctx\.assuranceLevel<2/);
 assert.match(worker,/selected_scopes\.length>50/);
 assert.match(worker,/public\.sba_standardize_school_scopes/);
 assert.match(worker,/public\.sba_standardize_nis_approved_scopes/);
 assert.match(worker,/tenantTx<any\[\]>\(sql,ctx/);
});
test("no silent failure when a click encounters an API failure",()=>{
 assert.match(ui,/el\.classList\.remove\("hidden"\)/);
 assert.match(ui,/window\.EdusentiaNotify\?\.\("SBA action did not complete"/);
 assert.match(ui,/Five-column school review could not open:/);
 assert.match(ui,/No subject scheme was changed/);
 assert.match(ui,/trigger\.disabled=true;trigger\.setAttribute\("aria-busy","true"\)/);
 assert.match(ui,/trigger\.removeAttribute\("aria-busy"\)/);
 assert.match(ui,/byId\("sbaStandardize"\)\?\.addEventListener\("click",launchStandardization\)/);
 assert.match(ui,/blocked_saved_results:"Recorded marks/);
 assert.match(ui,/blocked_locked_reports/);
 assert.match(ui,/blocked_submitted_scores/);
 assert.match(ui,/existing saved marks|Existing saved marks|saved marks/i);
 assert.doesNotThrow(()=>new Function(ui));
});
test("universal 50/50 formula available to every future school",()=>{
 for(const [code,max,weight,order] of [
   ["TEST1",20,10,1],["TEST2",20,10,2],["GROUP",40,20,3],
   ["PROJECT",20,10,4],["EXAM",100,50,5]
 ]) assert.match(sql,new RegExp("'"+code+"',"+max+","+weight+","+order+",true"));
 assert.match(sql,/FROM public\.class_subjects cs/);
 assert.match(sql,/v_term uuid:=public\.safe_uuid\(p_payload->>'term_id'\)/);
 assert.match(sql,/app\.current_tenant_id\(\)/);
 assert.match(sql,/public\.require_sensitive_access\(\)/);
 assert.match(sql,/LOCK TABLE public\.subject_results IN SHARE ROW EXCLUSIVE MODE/);
 assert.match(sql,/v_saved>0 THEN 'blocked_saved_results'/);
 assert.match(sql,/v_locked>0 THEN 'blocked_locked_reports'/);
 assert.match(sql,/v_submitted>0 THEN 'blocked_submitted_scores'/);
 assert.match(sql,/REVOKE ALL ON public\.sba_universal_standard_audit FROM PUBLIC,edusentia_worker_runtime/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.sba_standardize_school_scopes\(jsonb\) FROM PUBLIC/);
 assert.doesNotMatch(sql,/edusentia_nis_000001|NIS-000001|4609e4b5-fdfa/);
 assert.doesNotMatch(sql,/\b(?:DELETE FROM|UPDATE)\s+public\.(?:student_reports|subject_results|assessment_score_entries)\b/i);
 assert.match(install,/run_once "0105_universal_five_component_sba"/);
});
test("new browser and PWA scripts are cache-busted without removing original certified SBA release lineage",()=>{
 for(const file of [index,sw]) assert.match(file,/sba-scores\.js\?v=20261211-schoolwide-fivecolumn-v1-20261213-route-recovery/);
 assert.match(sw,/sba-scores\.css\?v=20261211-sba-review-compact-v2/);
});
