import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const html=fs.readFileSync("frontend/index.html","utf8");
const app=fs.readFileSync("frontend/app.js","utf8");
const ui=fs.readFileSync("frontend/ghana-standards.js","utf8");
const api=fs.readFileSync("frontend/api-client.js","utf8");
const css=fs.readFileSync("frontend/ghana-standards.css","utf8");
test("school leadership can navigate responsive Ghana standards workspace",()=>{
  assert.match(app,/const anchor=role\(\)==="system_admin"\?"school_calendar":"notifications"/);
  assert.match(app,/order=index<0\?\[\.\.\.order,"ghana_standards"\]/);
  assert.match(ui,/registerView\(\{id:"ghana_standards"/);
  assert.match(ui,/roles:\["system_admin","principal"\]/);
  assert.match(ui,/canWrite=\(\)=>P.role\(\)==="system_admin"/);
  assert.match(html,/ghana-standards\.js/);
  assert.match(html,/ghana-standards\.css/);
  assert.match(css,/@media\(max-width:650px\)/);
});
test("Ghana workspace exposes curriculum, assessment, evidence, and official sources",()=>{
  for(const x of ["School setup","Curriculum","Assessments","Inspection evidence","Official sources"]){
    assert.ok(ui.includes(x),x);
  }
  assert.match(ui,/profile\.curriculumBindings\.push/);
  assert.match(ui,/profile\.assessmentPolicies\.push/);
  assert.match(ui,/profile\.evidence=/);
  assert.match(ui,/weights totalling exactly 100%/);
  assert.match(ui,/not a WAEC CASS upload/);
  assert.match(ui,/School records are private to your institution/);
});
test("Ghana settings calls are tenant-authenticated and version guarded",()=>{
  assert.match(api,/ghanaProfile:\(\)=>request\("\/api\/ghana\/profile"\)/);
  assert.match(api,/ghanaReadiness:\(\)=>request\("\/api\/ghana\/readiness"\)/);
  assert.match(api,/saveGhanaProfile:\(revision,profile\)/);
  assert.match(ui,/api\(\)\.saveGhanaProfile\(profile\.revision,profile\)/);
  assert.match(ui,/esc=x=>String/);
});
