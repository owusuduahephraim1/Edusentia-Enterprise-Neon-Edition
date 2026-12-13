import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const file=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const css=file("frontend/enterprise-workspace-sky-theme.css");
const art=file("frontend/assets/edusentia-workspace-sky-v1.svg");
const tenant=file("frontend/index.html");
const platform=file("frontend/platform-saas-admin.html");
const schoolApp=file("frontend/app.js");
const panels=file("frontend/parity-enterprise-workspaces.js");
const sw=file("frontend/service-worker.js");
const href="enterprise-workspace-sky-theme.css?v=20261213-workspace-sky-v1";

test("selected screenshot style is recreated as an original clean blue background without demo school data",()=>{
  assert.match(art,/<svg\s[^>]*viewBox="0 0 1600 1000"/);
  assert.match(art,/<linearGradient\s+id="canvas"/);
  assert.match(art,/<linearGradient\s+id="rightGlow"/);
  assert.match(art,/<linearGradient\s+id="arc"/);
  assert.match(art,/#ffffff|#f9fbff/);
  assert.match(art,/#9bc8f8|#afd3ff|#82bafa/);
  assert.doesNotMatch(art.replace('xmlns="http://www.w3.org/2000/svg"',""),/data:|<image|<foreignObject|<script|https?:\/\//i);
  assert.doesNotMatch(art,/Angela|Beatrice|Nipe|Frihands|Ephraim|48\.0%/i);
});

test("theme is loaded last in both authenticated console entrypoints",()=>{
  for(const html of [tenant,platform]){
    assert.ok(html.includes('href="'+href+'"'));
    const lastStyle=[...html.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].at(-1)?.[1];
    assert.equal(lastStyle,href,"the theme must override older workspace-canvas styles");
  }
  assert.match(tenant,/id="appShell"\s+class="app-shell hidden"/);
  assert.match(platform,/id="paConsole"\s+class="pa-app hidden"/);
});

test("public login, registration, verification, and payment documents never receive workspace background",()=>{
  for(const p of [
    "frontend/register.html","frontend/applicant-status.html","frontend/applicant-setup.html",
    "frontend/admin-setup.html","frontend/payment-return.html","frontend/about.html","frontend/verify-card.html"
  ]) assert.ok(!file(p).includes(href),p+" must not show authenticated workspace theme");
  assert.ok(css.includes("body.eds-enterprise-ui #appShell .workspace"));
  assert.ok(css.includes("body.eds-enterprise-ui #paConsole .pa-workspace"));
  assert.doesNotMatch(css,/(^|\n)\s*(body|html|\.auth-view|\.pa-auth-view)\s*\{[^}]*background/i);
});

test("statistic tints express meaning and preserve all displayed live values",()=>{
  assert.match(css,/\.stat-card:has\(\.stat-icon\.blue\)/);
  assert.match(css,/\.stat-card:has\(\.stat-icon\.green\)/);
  assert.match(css,/\.stat-card:has\(\.stat-icon\.purple\)/);
  assert.match(css,/\.stat-card:has\(\.stat-icon\.gold\)/);
  assert.match(css,/\.pa-stat\.red/);
  assert.match(schoolApp,/function dashboardMetricTone\(label,fallback/);
  for(const name of ["Active Students","Active Teachers","Active Users","Report Cards"]){
    assert.ok(schoolApp.includes('"'+name+'",metrics?') || schoolApp.includes('"'+name+'",reports'),name);
  }
  assert.ok(schoolApp.includes('certified("get_role_dashboard"'));
  assert.ok(panels.includes("metricTone(k)"));
  assert.doesNotMatch(css,/content:\s*["']\d+["']/);
});

test("school report state colours follow named states instead of item indexes",()=>{
  for(const [label,slug] of [
    ["Draft","draft"],["Submitted","submitted"],["Approved","approved"],["Completion","completion"]
  ]){
    assert.ok(schoolApp.includes('class="metric eds-metric-'+slug+'"><span>'+label+'</span>'));
    assert.ok(css.includes(".eds-metric-"+slug));
  }
});

test("the same style is available to future tenants and every signed-in role",()=>{
  assert.doesNotMatch(css,/NIS-000001|FEC-000004|tenantCode|data-role|\[data-tenant\]/);
  assert.ok(css.includes("#appShell .workspace"));
  assert.ok(css.includes("#paConsole .pa-workspace"));
  assert.ok(css.includes("background-attachment:fixed"));
  assert.ok(css.includes("@media(max-width:820px)"));
  assert.ok(css.includes("@media(max-width:560px)"));
  assert.ok(css.includes("@media(forced-colors:active)"));
  assert.ok(css.includes("@media print"));
  assert.ok(css.includes("background:#fff!important"));
});

test("PWA has versioned CSS and local SVG in the updated precache",()=>{
  assert.match(sw,/const CACHE = "edusentia-neon-v58-short-student-aliases-v1"/);
  assert.ok(sw.includes("./"+href));
  assert.ok(sw.includes("./assets/edusentia-workspace-sky-v1.svg"));
  assert.ok(css.includes('url("assets/edusentia-workspace-sky-v1.svg")'));
});
