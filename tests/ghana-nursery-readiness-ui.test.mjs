import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const read=p=>fs.readFileSync(p,"utf8");
const gh=read("frontend/ghana-standards.js");
const worker=read("worker/src/ghana-standards.ts");
const sql=read("database/reference-compat/0097_ghana_readiness_operational_metrics.sql");
const install=read("database/reference-compat/install-operational-parity.sh");
const post=read("database/reference-compat/verify-ghana-stage3-after-readonly.sql");
const ci=read(".github/workflows/ghana-cass-evidence-ci.yml");
const shell=read("frontend/app.js");
const platform=read("frontend/platform-saas-admin.js");
const css=read("frontend/style.css");
const platformCss=read("frontend/platform-saas-admin.css");

test("Nursery 1–2 is separately selectable without being treated as KG",()=>{
  assert.match(gh,/\["NURSERY","Nursery \(1–2\)"\]/);
  assert.match(gh,/\["KG","Kindergarten \(KG 1–2\)"\]/);
  assert.match(worker,/const LEVELS=\["NURSERY","KG","PRIMARY","JHS","SHS"\]/);
  assert.match(worker,/p\.levels\.length>LEVELS\.length/);
  assert.match(worker,/NURSERY:"school_early_childhood"/);
  assert.match(worker,/levels\.includes\("SHS"\)/);
  assert.match(gh,/Nursery through SHS/);
});
test("secure school-only operational count RPC replaces empty foundation metrics",()=>{
  assert.match(sql,/create or replace function public\.ghana_operational_readiness_counts\(\)/i);
  assert.match(sql,/security definer/i);
  assert.match(sql,/app\.current_tenant_id\(\)/);
  assert.match(sql,/public\.current_app_role\(\)/);
  assert.match(sql,/count\(\*\) from app\.tenants/);
  assert.match(sql,/from public\.students s[\s\S]*s\.deleted_at is null and s\.status='active'/);
  assert.match(sql,/from public\.teachers t[\s\S]*t\.deleted_at is null and t\.active is true/);
  for(const name of ["classes","assessment_schemes","grading_scales","subjects","academic_years","terms"])
    assert.match(sql,new RegExp("from public\\."+name+"\\b"));
  assert.match(sql,/revoke all on function public\.ghana_operational_readiness_counts\(\) from public/);
  assert.match(sql,/grant execute on function public\.ghana_operational_readiness_counts\(\)[\s\S]*to edusentia_worker_runtime/);
  assert.doesNotMatch(sql,/\bgrant (?:all|select) on (?:table )?public\.students\b/i);
  assert.match(worker,/select public\.ghana_operational_readiness_counts\(\) as result/);
  assert.doesNotMatch(worker,/from academics\.classes where tenant_id/);
  assert.doesNotMatch(worker,/from app\.students where tenant_id/);
  assert.match(install,/reconcile_once_recorded "0097_ghana_readiness_operational_metrics"/);
  assert.ok(install.indexOf('"0097_ghana_readiness_operational_metrics"')>
    install.indexOf('"0096_ghana_cass_evidence_register"'));
  assert.match(post,/0097_ghana_readiness_operational_metrics/);
  assert.match(post,/Ghana readiness aggregate must remain school-only/);
  assert.match(ci,/ghana-operational-readiness-schema\.sql/);
  assert.match(ci,/ghana-operational-readiness-test\.sql/);
  assert.match(ci,/0097_ghana_readiness_operational_metrics\.sql/);
});
test("every school and platform workspace uses page skeleton rather than plain loading text",()=>{
  assert.match(gh,/P\.loading\("Loading Ghana School Standards",\{layout:"page"\}\)/);
  assert.match(shell,/showWorkspaceNavigationLoading\(item\.label,item\.subtitle\)/);
  assert.match(shell,/beginExternalWorkspaceLoading\(external\.label\)/);
  assert.match(platform,/function platformWorkspaceLoading\(view=state.view\)/);
  assert.match(platform,/if\(\$\("#paContent"\)\)\$\("#paContent"\)\.innerHTML=platformWorkspaceLoading\(view\)/);
  assert.match(platform,/requestAnimationFrame\(\(\)=>requestAnimationFrame\(\(\)=>\{if\(state\.view===view\)render\(\);\}\)\)/);
});
test("success feedback fades away, while error text remains visible",()=>{
  const start=shell.indexOf("  const flashTimers=new WeakMap();");
  const end=shell.indexOf("  function confirmAction(",start);
  assert.ok(start>=0&&end>start);
  const timers=new Map();let nextId=0;const classes=new Set();
  const node={textContent:"",dataset:{},classList:{
    add:n=>classes.add(n),remove:n=>classes.delete(n),toggle:(n,enabled)=>enabled?classes.add(n):classes.delete(n)}};
  const stack={appendChild(n){this.node=n;}};
  const context={WeakMap,clearTimeout:id=>timers.delete(id),
    setTimeout:(fn,delay)=>{const id=++nextId;timers.set(id,{fn,delay});return id;},
    byId:()=>stack,
    document:{createElement:()=>({className:"",innerHTML:"",classList:{add(n){this.last=n;}},
      setAttribute(){},remove(){this.removed=true;}})},
    escapeHtml:s=>String(s??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")};
  const f=vm.runInNewContext('(function(){'+shell.slice(start,end)+
    'return {flashStatus,notifyAction};})()',context);
  f.flashStatus(node,"Saved successfully","success");
  assert.equal(node.textContent,"Saved successfully");
  assert.ok(classes.has("eds-transient-feedback"));
  const fade=[...timers.values()].find(x=>x.delay===4100);
  assert.ok(fade);fade.fn();
  assert.ok(classes.has("is-leaving"));
  const clear=[...timers.values()].find(x=>x.delay===420);
  assert.ok(clear);clear.fn();
  assert.equal(node.textContent,"");
  f.flashStatus(node,"Validation failed","error");
  assert.equal(node.textContent,"Validation failed");
  const toast=f.notifyAction("Saved","<script>unsafe</script>","success");
  assert.match(toast.className,/toast success/);
  assert.doesNotMatch(toast.innerHTML,/<script>/);
  assert.match(toast.innerHTML,/&lt;script&gt;/);
  assert.ok([...timers.values()].some(x=>x.delay===4700));
  assert.match(css,/\.toast\.is-leaving\{opacity:0/);
  assert.match(css,/\.eds-transient-feedback\.is-leaving\{opacity:0/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
});
test("platform messages and Ghana save use accessible reusable fade patterns",()=>{
  assert.match(platform,/if\(message&&kind==="success"\)/);
  assert.match(platform,/n\.classList\.add\("is-leaving"\)/);
  assert.match(platformCss,/\.pa-status\.is-leaving\{opacity:0/);
  assert.match(gh,/P\.flashStatus\(box,value,kind\)/);
  assert.match(gh,/P\.notifyAction\("School standards saved"/);
  assert.match(read("frontend/parity-common.js"),/EdusentiaShell\.flashStatus\(el,text,kind\)/);
});

test("Ghana save action stays fixed at the right as success and error feedback changes",()=>{
  const ghCss=read("frontend/ghana-standards.css");
  assert.ok(ghCss.includes(".gh-actions{display:grid;grid-template-columns:minmax(0,1fr) max-content"));
  assert.ok(ghCss.includes(".gh-actions #ghSave{grid-column:2;grid-row:1;justify-self:end"));
  assert.ok(ghCss.includes("#ghanaStatus{grid-column:1 / -1;grid-row:2"));
  assert.ok(ghCss.includes("min-height:1.4em"));
  assert.match(gh,/id="ghanaStatus" role="status" aria-live="polite"/);
  assert.match(gh,/id="ghSave">Save school standards/);
});
