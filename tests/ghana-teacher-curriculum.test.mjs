import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const server=fs.readFileSync("worker/src/ghana-standards.ts","utf8");
const client=fs.readFileSync("frontend/api-client.js","utf8");
const library=fs.readFileSync("frontend/teacher-planning-library.js","utf8");
test("teachers receive safe tenant-scoped official curriculum mappings",()=>{
  assert.match(server,/path==="\/api\/ghana\/curriculum"/);
  assert.match(server,/\["system_admin","principal","class_teacher","subject_teacher"\]/);
  assert.match(server,/const profile:any=await read\(sql,ctx\)/);
  assert.match(server,/bindings:profile\.curriculumBindings\|\|\[\]/);
  assert.match(client,/ghanaCurriculum:\(\)=>request\("\/api\/ghana\/curriculum"\)/);
});
test("teacher library uses official source links without claiming approval",()=>{
  assert.match(library,/function renderGhanaCurriculumCard\(\)/);
  assert.match(library,/await api\(\)\.ghanaCurriculum\(\)/);
  assert.match(library,/renderGhanaCurriculumCard\(\)/);
  assert.match(library,/does not constitute NaCCA approval/);
  assert.match(library,/target="_blank" rel="noopener noreferrer"/);
});
