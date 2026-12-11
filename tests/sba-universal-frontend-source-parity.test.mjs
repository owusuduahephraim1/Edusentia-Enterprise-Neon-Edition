import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const ui=source("frontend/sba-scores.js");
const index=source("frontend/index.html");
const serviceWorker=source("frontend/service-worker.js");

test("Published five-component SBA interface stays in default branch source",()=>{
  assert.doesNotThrow(()=>new Function(ui));
  for(const token of [
    "TEST1","TEST2","GROUP","PROJECT","EXAM",
    "school-standardize","isFiveColumnScheme",
    "Select eligible subjects","sbaStandardizeApply",
    "SBA 50:50 Pilot -","APPROVE FIVE-COMPONENT SBA"
  ])assert.ok(ui.includes(token),"Missing universal SBA frontend: "+token);
  assert.match(ui,/data-sba-standard-scope/);
  assert.match(ui,/term_id:state\.term/);
  assert.match(ui,/ctx|schoolCode/);
});

test("Versioned browser source and service worker both load the reviewed SBA",()=>{
  const tag="20261211-schoolwide-fivecolumn-v1";
  const cssTag="20261211-sba-review-compact-v2";
  assert.ok(index.includes("sba-scores.js?v="+tag));
  assert.ok(serviceWorker.includes("sba-scores.js?v="+tag));
  assert.ok(index.includes("sba-scores.css?v="+cssTag));
  assert.ok(serviceWorker.includes("sba-scores.css?v="+cssTag));
  assert.match(serviceWorker,/edusentia-neon-v58-short-student-aliases-v1/);
  assert.doesNotThrow(()=>new Function(serviceWorker));
});

test("Teacher and school release source never invents legacy component marks",()=>{
  assert.match(ui,/blocked_saved_results/);
  assert.match(ui,/isFiveColumnScheme\(preview\?\.components\)/);
  assert.match(ui,/approve selected pilot scope|Approve selected pilot scope/i);
  assert.doesNotMatch(ui,/hardcoded(?:Score|Mark)\s*=\s*0/);
});
