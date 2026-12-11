import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=name=>fs.readFileSync(name,"utf8");
const sql=read("database/reference-compat/0100_sba_scores_entry_foundation.sql");
const shell=read("frontend/app.js");
const html=read("frontend/index.html");
const sw=read("frontend/service-worker.js");
const css=read("frontend/sba-scores.css");
const worker=read("worker/src/sba-scores.ts");
const routes=read("worker/src/routes.ts");

function previewEngine(){
  const sandbox={
    window:{EdusentiaParity:{registerView(view){sandbox.view=view;}}},
  };
  vm.runInNewContext(read("frontend/sba-scores.js"),sandbox,{filename:"sba-scores.js"});
  return {preview:sandbox.window.EdusentiaSbaScores.preview,view:sandbox.view};
}
const componentsFor=examWeight=>[
  {id:"test1",maximum_score:20,weight:(100-examWeight)*.2,required:true},
  {id:"test2",maximum_score:20,weight:(100-examWeight)*.2,required:true},
  {id:"group",maximum_score:40,weight:(100-examWeight)*.4,required:true},
  {id:"project",maximum_score:20,weight:(100-examWeight)*.2,required:true},
  {id:"exam",maximum_score:100,weight:examWeight,required:true}
];
const marks={test1:16,test2:18,group:33,project:14,exam:76};

test("SBA dynamic formula matches 50:50 and 30:70 policy examples",()=>{
  const {preview}=previewEngine();
  assert.equal(preview(componentsFor(50),marks).total,78.5);
  assert.equal(preview(componentsFor(70),marks).total,77.5);
  assert.equal(preview(componentsFor(50),marks).complete,true);
});
test("An absent component is incomplete but an explicitly entered zero is valid",()=>{
  const {preview}=previewEngine();
  const c=componentsFor(50);
  const missing={...marks};delete missing.test1;
  assert.equal(preview(c,missing).complete,false);
  assert.equal(preview(c,missing).total,null);
  assert.equal(preview(c,{...marks,test1:0}).complete,true);
  assert.equal(preview(c,{...marks,test1:0}).total,70.5);
});
test("SBA navigation is gated by authenticated school setting and role",()=>{
  const {view}=previewEngine();
  assert.equal(view.id,"sba_scores");
  assert.equal(view.when({sba_entry_enabled:true}),true);
  assert.match(shell,/sba_scores/);
  assert.match(html,/sba-scores\.css\?v=20261211-schoolwide-fivecolumn-v1/);
  assert.match(html,/sba-scores\.js\?v=20261211-schoolwide-fivecolumn-v1/);
  assert.match(sw,/sba-scores\.js\?v=20261211-schoolwide-fivecolumn-v1/);
  assert.match(css,/sba-table-scroll/);
  assert.match(css,/@media\(max-width:650px\)/);
});
test("SBA SQL uses canonical reports and score entries, never separate mark storage",()=>{
  assert.match(sql,/enabled boolean NOT NULL DEFAULT false/);
  assert.match(sql,/CREATE OR REPLACE FUNCTION public\.sba_workspace/);
  assert.match(sql,/public\.resolve_assessment_scheme/);
  assert.match(sql,/public\.can_score_class_subject_for_term/);
  assert.match(sql,/public\.save_report_card\(jsonb_build_object/);
  assert.match(sql,/INSERT INTO public\.assessment_score_entries/);
  assert.match(sql,/public\.build_report_snapshot/);
  assert.match(sql,/v_scheme_existing IS DISTINCT FROM v_scheme/);
  assert.doesNotMatch(sql,/CREATE TABLE(?: IF NOT EXISTS)? public\.sba_.*marks/i);
});
test("Every SBA canonical write is guarded by role, term, report status and version",()=>{
  assert.match(sql,/v_role NOT IN \('class_teacher','subject_teacher'\)/);
  assert.match(sql,/v_status NOT IN \('draft','returned'\)/);
  assert.match(sql,/v_version<>v_expected/);
  assert.match(sql,/v_sub\.status NOT IN \('draft','changes_requested'\)/);
  assert.match(sql,/IF v_score<0 OR v_score>v_maximum OR scale\(v_score\)>2/);
  assert.match(sql,/jsonb_typeof\(v_component->'raw_score'\)<>'number'/);
  assert.match(sql,/v_component_id=ANY\(v_seen\)/);
  assert.match(sql,/sba_protect_submitted_components/);
  assert.match(sql,/sba_protect_submitted_scheme/);
});
test("School data and the new status tables remain inaccessible to ordinary browser roles",()=>{
  assert.match(sql,/ALTER TABLE public\.sba_score_submissions ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/REVOKE ALL ON public\.sba_score_submissions FROM PUBLIC, edusentia_worker_runtime/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.sba_workspace\(text,jsonb\) FROM PUBLIC/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.sba_workspace\(text,jsonb\) TO edusentia_worker_runtime/);
  assert.match(sql,/public\.require_sensitive_access\(\)/);
  assert.match(worker,/ctx\.assuranceLevel<2/);
  assert.match(worker,/tenantTx<any\[\]>/);
  assert.match(routes,/handleSbaScores\(request,sql,ctx,requestId\)/);
});
test("Omitted score fields are preserved with a bounded explicit update and idempotency",()=>{
  assert.match(sql,/jsonb_array_length\(v_components\) NOT BETWEEN 1 AND 20/);
  assert.match(sql,/INSERT INTO public\.sba_score_write_receipts/);
  assert.match(sql,/request_hash<>v_fingerprint/);
  assert.match(sql,/on conflict\(subject_result_id,component_id\)/i);
  assert.doesNotMatch(sql,/DELETE FROM public\.assessment_score_entries/);
  assert.match(worker,/if\(!Array\.isArray\(items\)\|\|items\.length<1\|\|items\.length>20\)/);
  assert.match(worker,/return error\("forbidden","An assigned teacher must enter or submit scores"/);
});
