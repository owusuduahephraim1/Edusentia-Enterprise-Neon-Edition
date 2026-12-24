import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const html=readFileSync("frontend/index.html","utf8");
const sw=readFileSync("frontend/service-worker.js","utf8");
const ui=readFileSync("frontend/ghana-standards.js","utf8");
test("Ghana standards and teacher planning assets use the same cache-busted URLs",()=>{
  for(const asset of [
    "ghana-standards.js?v=20261202-nursery-ui-v1",
    "ghana-standards.css?v=20261202-nursery-ui-v1",
    "teacher-planning-library.js?v=20261203-academic-roles-v3"
  ]) {
    assert.ok(html.includes(asset), "Missing app asset "+asset);
    assert.ok(sw.includes("./"+asset), "Missing offline shell asset "+asset);
  }
  assert.match(sw,/edusentia-neon-v58-short-student-aliases-v1/);
});
test("Phase 3 Principal/Teacher assets and review navigation remain pinned for offline use",()=>{
  for(const asset of [
    "app.js?v=20261203-mobile-nav-v6",
    "teacher-planning-library.js?v=20261203-academic-roles-v3",
    "enterprise-academic-roles-v3.css?v=20261203-academic-roles-v3"
  ]){
    assert.ok(html.includes(asset),"Missing Phase 3 HTML asset "+asset);
    assert.ok(sw.includes("./"+asset),"Missing Phase 3 offline asset "+asset);
  }
  const app=readFileSync("frontend/app.js","utf8");
  const library=readFileSync("frontend/teacher-planning-library.js","utf8");
  const css=readFileSync("frontend/enterprise-academic-roles-v3.css","utf8");
  assert.match(app,/eds-principal-dashboard-head/);
  assert.match(app,/eds-teacher-dashboard-head/);
  assert.match(app,/data-dashboard-view="teacher_library"/);
  assert.match(library,/role="tab" aria-selected=/);
  assert.match(library,/tabindex=/);
  assert.match(library,/ArrowRight/);
  assert.match(library,/ArrowLeft/);
  assert.match(library,/Home/);
  assert.match(library,/End/);
  assert.match(css,/teacher-library-welcome/);
  assert.match(css,/signature-panel/);
  assert.match(css,/@media print/);
});

test("Phase 4 Finance, Guardian and Student assets share the same versioned offline shell",()=>{
  for(const asset of [
    "app.js?v=20261203-mobile-nav-v6",
    "finance-accounts.js?v=20261224-account-content-v1",
    "guardian-workspace.js?v=20261224-finance-family-v1",
    "tenant-accountant-dashboard-v1.js?v=20261224-account-content-v1",
    "tenant-r40-product-fixes.js?v=20261224-finance-family-v1",
    "enterprise-finance-family-student-v4.css?v=20261203-family-finance-v4"
  ]){
    assert.ok(html.includes(asset),"Missing Phase 4 HTML asset "+asset);
    assert.ok(sw.includes("./"+asset),"Missing Phase 4 cache asset "+asset);
  }
  const finance=readFileSync("frontend/finance-accounts.js","utf8");
  const css=readFileSync("frontend/enterprise-finance-family-student-v4.css","utf8");
  const app=readFileSync("frontend/app.js","utf8");
  assert.match(finance,/role="tablist" aria-label="Accounts Office sections"/);
  assert.match(finance,/role="tabpanel"/);
  assert.match(finance,/ArrowRight/);
  assert.match(finance,/ArrowLeft/);
  assert.match(finance,/aria-selected/);
  assert.match(app,/eds-family-dashboard-head/);
  assert.match(app,/eds-family-children-head/);
  assert.match(css,/student-portal-panel/);
  assert.match(css,/finance-hold-banner/);
  assert.match(css,/@media print/);
});

test("principals can export aggregate readiness records without editing school standards",()=>{
  assert.match(ui,/if\(!canWrite\(\)\)content\.querySelectorAll/);
  assert.match(ui,/:not\(#ghExamExport\)/);
  assert.match(ui,/:not\(#ghExport\)/);
  assert.match(ui,/if\(canWrite\(\)&&\(tab==="school"\|\|tab==="evidence"\)\)collect\(\)/);
});
