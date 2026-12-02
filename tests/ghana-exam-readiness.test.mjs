import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const worker=fs.readFileSync("worker/src/ghana-standards.ts","utf8");
const ui=fs.readFileSync("frontend/ghana-standards.js","utf8");
const api=fs.readFileSync("frontend/api-client.js","utf8");
test("exam readiness reports aggregated active-term publication gaps without personal learner data",()=>{
  assert.match(worker,/path==="\/api\/ghana\/exam-readiness"/);
  assert.match(worker,/academics\.enrollments e/);
  assert.match(worker,/academics\.student_reports r/);
  assert.match(worker,/t\.is_active=true/);
  assert.match(worker,/r\.status='published'/);
  assert.match(worker,/e\.status='active'/);
  assert.match(worker,/Not WAEC submission, CASS verification/);
  assert.doesNotMatch(worker,/select .*first_name.*last_name/i);
});
test("exam readiness is visible to leaders and exports aggregate CSV without personal names",()=>{
  assert.match(api,/ghanaExamReadiness:\(\)=>request\("\/api\/ghana\/exam-readiness"\)/);
  assert.match(ui,/function examsTab\(\)/);
  assert.match(ui,/function exportExams\(\)/);
  assert.match(ui,/Potential gap/);
  assert.match(ui,/three-year WAEC continuous assessment/);
  assert.match(ui,/school-term-report-readiness.csv/);
});

test("Ghana Standards workspace remains usable while the exam API is rolling out",()=>{
  assert.match(ui,/ghanaExamReadiness\(\)\.catch\(\(\)=>\(\{rows:\[\],unavailable:true\}\)\)/);
  assert.match(ui,/report-readiness service is not yet available/);
  assert.match(ui,/examReadiness\?\.unavailable\?' disabled'/);
});

test("aggregate exam CSV disarms spreadsheet formula injection from school labels",()=>{
  assert.match(ui,/const safe=\/\^\\s\*\[=\+\\-@\]\//);
  assert.match(ui,/\?"'"\+raw:raw/);
  assert.match(ui,/replace\(\/"\/g,'""'\)/);
});

test("WASSCE 2027 and BECE leadership review guidance is level-scoped and clearly advisory",()=>{
  assert.match(ui,/profile\.levels\?\.includes\("SHS"\)/);
  assert.match(ui,/WASSCE-SC 2027: three-year CASS evidence review/);
  assert.match(ui,/every applicable term or semester/);
  assert.match(ui,/does not determine exam eligibility/);
  assert.match(ui,/profile\.levels\?\.includes\("JHS"\)/);
  assert.match(ui,/BECE: Junior High assessment preparation/);
  assert.match(ui,/not a BECE eligibility check/);
});
