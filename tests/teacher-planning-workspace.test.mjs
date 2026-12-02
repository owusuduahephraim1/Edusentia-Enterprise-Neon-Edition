import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read=path=>fs.readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("Teacher Library separates its named workspaces without modifying certified role ACLs",()=>{
  let view;
  const sandbox={window:{EdusentiaParity:{registerView:x=>view=x}},console,Date,Set,Map,URLSearchParams};
  vm.runInNewContext(read("frontend/teacher-planning-library.js"),sandbox);
  assert.equal(view.id,"teacher_library");
  for(const title of [
    "Overview","Schemes of Learning","Lesson Plan Generator","Weekly Plans",
    "Teaching Resources","Submission & Review","Reports & Activity"
  ])assert.match(read("frontend/teacher-planning-library.js"),new RegExp(title));
  assert.match(read("frontend/teacher-planning-library.css"),/teacher-workspace-hidden\{display:none!important\}/);
  assert.doesNotMatch(read("frontend/app.js"),/parent_guardian:[^\n]*teacher_library/);
});

test("Resource endpoint enforces tenant R2 key and file signatures",()=>{
  const worker=read("worker/src/teaching-library.ts");
  for(const phrase of [
    'resource_can_upload','resource_register','resource_file','resource_archive',
    'const RESOURCE_TYPES','file_size','ctx.tenantId','new TextDecoder',
    'content-disposition'
  ])assert.ok(worker.includes(phrase),phrase);
  assert.match(worker,/const expected="tenants\/"\+ctx\.tenantId/);
  assert.match(worker,/resource_register",\{/);
  assert.match(worker,/const maximum=kind==="template"\?5\*1024\*1024:10\*1024\*1024/);
});

test("AI drafting is explicitly enabled and does not persist suggestions without teacher review",()=>{
  const ui=read("frontend/teacher-planning-library.js");
  const worker=read("worker/src/teaching-library.ts");
  const migration=read("database/reference-compat/0091_teacher_library_resources_ai_archive.sql");
  assert.match(ui,/ai_enabled\?'<button id="teacherLibraryAIImprove"/);
  // Both the legacy single-day and new weekly day-by-day editors insert
  // AI suggestions locally; only the explicit Save action may persist them.
  assert.match(ui,/AI suggestions inserted into this editor only/);
  assert.match(ui,/Daily phase suggestions prepared in this editor only/);
  assert.match(ui,/byId\\("teacherLibrarySavePlan"\\)\\.onclick=async/);
  assert.match(ui,/ai_configure/);
  assert.match(worker,/if\(method==="POST"&&path==="\/api\/teaching-library\/ai\/draft"\)/);
  assert.match(worker,/env\.AI\.run/);
  assert.match(worker,/max_tokens:1300/);
  assert.doesNotMatch(worker,/if\(method==="POST"&&path==="\/api\/teaching-library\/ai\/draft"\)\s*\{[\s\S]*?return json\(\{ok:true,result:\{draft,[\s\S]*?plans_batch/);
  assert.match(migration,/p_action='ai_authorize'/);
  assert.match(migration,/teacher_confirmed/);
  assert.match(migration,/draft_count<20/);
  assert.match(migration,/NOT public\.license_write_allowed/);
  assert.match(read("worker/wrangler.jsonc"),/"ai":\s*\{\s*"binding":\s*"AI"\s*\}/);
});

test("Reporting escapes spreadsheet formulas, approved plans can archive with audit",()=>{
  const ui=read("frontend/teacher-planning-library.js");
  const sql=read("database/reference-compat/0091_teacher_library_resources_ai_archive.sql");
  assert.match(ui,/csvCell\(value\)/);
  assert.match(ui,/teacherLibraryExportCSV/);
  assert.match(ui,/teacherLibrarySaveAI/);
  assert.match(sql,/IF p_action='plan_archive'/);
  assert.match(sql,/v_plan\.status<>'approved'/);
  assert.match(sql,/event_type,note/);
  assert.match(sql,/'archived'/);
  assert.match(sql,/REVOKE ALL ON TABLE public\.teaching_resources/);
  assert.match(read("database/reference-compat/install-operational-parity.sh"),/0091_teacher_library_resources_ai_archive/);
});
