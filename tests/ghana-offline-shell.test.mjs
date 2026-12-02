import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html=readFileSync("frontend/index.html","utf8");
const sw=readFileSync("frontend/service-worker.js","utf8");
const ui=readFileSync("frontend/ghana-standards.js","utf8");
test("Ghana standards and teacher planning assets use the same cache-busted URLs",()=>{
  for(const asset of [
    "ghana-standards.js?v=20261202-allroles-load-v2",
    "ghana-standards.css?v=20261202-allroles-load-v2",
    "teacher-planning-library.js?v=20261130-unified-loader"
  ]) {
    assert.ok(html.includes(asset), "Missing app asset "+asset);
    assert.ok(sw.includes("./"+asset), "Missing offline shell asset "+asset);
  }
  assert.match(sw,/edusentia-neon-v50-allroles-loading/);
});
test("principals can export aggregate readiness records without editing school standards",()=>{
  assert.match(ui,/if\(!canWrite\(\)\)content\.querySelectorAll/);
  assert.match(ui,/:not\(#ghExamExport\)/);
  assert.match(ui,/:not\(#ghExport\)/);
  assert.match(ui,/if\(canWrite\(\)&&\(tab==="school"\|\|tab==="evidence"\)\)collect\(\)/);
});
