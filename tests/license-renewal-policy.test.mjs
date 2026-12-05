import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const root="frontend/license-renewal-centre.js";
const ui=fs.readFileSync(root,"utf8");
const renewalStyle=fs.readFileSync("frontend/license-renewal-centre.css","utf8");
const platformHtml=fs.readFileSync("frontend/platform-saas-admin.html","utf8");
const headerStyle=fs.readFileSync("frontend/enterprise-sticky-headers-v7.css","utf8");
const client=fs.readFileSync("frontend/api-client.js","utf8");
const platform=fs.readFileSync("frontend/platform-saas-admin.js","utf8");
const routes=fs.readFileSync("worker/src/platform-routes.ts","utf8");
const migration=fs.readFileSync("database/migrations/0025l_license_renewal_management.sql","utf8");
const runtimeGrants=fs.readFileSync("database/migrations/0025m_license_renewal_runtime_grants.sql","utf8");
const deployGate=fs.readFileSync(".github/workflows/deploy-worker.yml","utf8");

function renderWith(proposals=[],tenants=[]){
  const calls={read:0,save:0,approve:0,issue:0};
  const api={
    platformRenewalProposals:async()=>{calls.read++;return{proposals};},
    saveLicenseRenewalProposal:async()=>{calls.save++;},
    approveLicenseRenewalProposal:async()=>{calls.approve++;},
    issueApprovedLicenseRenewal:async()=>{calls.issue++;}
  };
  const context={window:{EdusentiaApi:api},alert:()=>{},confirm:()=>false,console};
  vm.runInNewContext(ui,context);
  const events={};
  const panel={innerHTML:"",addEventListener:(type,listener)=>{events[type]=listener;}};
  return context.window.EdusentiaRenewalCenter.mount(panel,{tenants,auditEvents:[]}).then(()=>({panel,events,calls}));
}
function future(days){return new Date(Date.now()+days*86400000).toISOString();}
const tenant={tenant_id:"11111111-1111-4111-8111-111111111111",
  tenant_code:"NIS-000001",school_name:"Nipe International School",
  plan_code:"professional",status:"active",database_state:"isolated_ready",
  license_period_label:"Term 1",license_expires_at:future(13),license_grace_days:0};
function proposal(days){
 return {id:"22222222-2222-4222-8222-222222222222",tenant_id:tenant.tenant_id,
  tenant_code:tenant.tenant_code,school_name:tenant.school_name,plan_code:"professional",
  period_label:"Term 2",starts_at:future(days),expires_at:future(days+100),
  status:"approved",grace_days:0};
}

test("renewal workspace mounts read-only and does not issue codes or edit school licences",async()=>{
 const {panel,calls}=await renderWith([], [tenant]);
 assert.match(panel.innerHTML,/Licence Renewal Management Centre/);
 assert.match(panel.innerHTML,/Nipe International School/);
 assert.match(panel.innerHTML,/Expires in 13 day/);
 assert.match(panel.innerHTML,/Prepare renewal/);
 assert.equal(calls.read,1);
 assert.equal(calls.save,0);
 assert.equal(calls.approve,0);
 assert.equal(calls.issue,0);
});

test("approved future proposal does not expose early code issuance",async()=>{
 const {panel,calls}=await renderWith([proposal(10)], [tenant]);
 assert.match(panel.innerHTML,/Issuance available from/);
 assert.doesNotMatch(panel.innerHTML,/data-renewal-action="issue"/);
 assert.equal(calls.issue,0);
});
test("approved 48-hour proposal displays a separate, explicitly invoked code action",async()=>{
 const {panel,calls}=await renderWith([proposal(1)], [tenant]);
 assert.match(panel.innerHTML,/data-renewal-action="issue"/);
 assert.match(panel.innerHTML,/72 hours/);
 assert.equal(calls.issue,0);
});

test("browser and API contracts distinguish save, approval and issuance",()=>{
 assert.match(platform,/EdusentiaRenewalCenter\?\.mount/);
 assert.match(platform,/const tenantRows=.*Renewal Centre below/);
 assert.match(client,/platformRenewalProposals/);
 assert.match(client,/saveLicenseRenewalProposal/);
 assert.match(client,/approveLicenseRenewalProposal/);
 assert.match(client,/issueApprovedLicenseRenewal/);
 assert.ok(routes.includes('if(method==="GET"&&p==="/api/platform/license-renewals"){'));
 assert.match(routes,/platform\.save_license_renewal_proposal/);
 assert.match(routes,/platform\.approve_license_renewal_proposal/);
 assert.match(routes,/platform\.issue_approved_license_renewal/);
 assert.match(routes,/renewal_approval_required/);
 assert.match(routes,/const ctx=await authed\(request,env\)/);
});

test("master schema is fail-closed and Worker has no renewal-table write privilege",()=>{
 assert.match(migration,/security definer/);
 assert.match(migration,/license_renewal_one_open_proposal_per_tenant/);
 assert.match(migration,/where status in \('draft','approved'\)/);
 assert.match(migration,/grant select on platform\.license_renewal_proposals to edusentia_worker_runtime/);
 assert.doesNotMatch(migration,/grant (insert|update|delete|all) on platform\.license_renewal_proposals to edusentia_worker_runtime/i);
 assert.match(migration,/renewal_code_only_within_48h_of_start/);
 assert.match(migration,/approved_renewal_is_locked/);
 assert.match(migration,/renewal_must_preserve_current_plan/);
 assert.doesNotMatch(migration,/update platform\.tenant_control set license_/);
 assert.doesNotMatch(migration,/PAYSTACK_MODE\s*=\s*live/);
});

test("school licence activation enforces start and expiry on the SERVER before applying changes",()=>{
 const guardSource=fs.readFileSync("worker/src/license-activation-window.ts","utf8");
 const js=stripTypeScriptTypes(guardSource,{mode:"transform"})
   .replace(/^export /gm,"");
 const {licenseActivationWindowFailure}=vm.runInNewContext(
   js+"\n({licenseActivationWindowFailure})",{Date,Number,String,NaN},
   {filename:"license-activation-window-guard.test.js"}
 );
 const start="2026-12-18T00:00:00.000Z",end="2027-03-26T23:59:59.999Z";
 const at=iso=>Date.parse(iso);
 assert.equal(licenseActivationWindowFailure(start,end,at("2026-12-17T23:59:59.999Z")),"not_started");
 assert.equal(licenseActivationWindowFailure(start,end,at(start)),null);
 assert.equal(licenseActivationWindowFailure(start,end,at("2026-12-18T23:59:59.999Z")),null);
 assert.equal(licenseActivationWindowFailure(start,end,at("2027-03-26T23:59:59.999Z")),"expired");
 assert.equal(licenseActivationWindowFailure(start,end,at("2027-04-01T00:00:00Z")),"expired");
 assert.equal(licenseActivationWindowFailure("",end,at(start)),"invalid");
 assert.equal(licenseActivationWindowFailure(start,start,at(start)),"invalid");
 assert.equal(licenseActivationWindowFailure(null,end,at(start)),"invalid");
 const schoolRoutes=fs.readFileSync("worker/src/routes.ts","utf8");
 const claim=schoolRoutes.indexOf("const claimedRows=await master");
 const check=schoolRoutes.indexOf("licenseActivationWindowFailure(claim.starts_at,claim.expires_at)",claim);
 const apply=schoolRoutes.indexOf("const appliedRows=await sql",claim);
 const release=schoolRoutes.indexOf("release_plan_authorization_claim(",claim);
 assert.ok(claim>=0&&check>claim&&apply>check&&release>apply,
   "Activation guard must execute after protected claim and before tenant changes, and release a rejected claim");
});

test("production master runtime grants match actual authenticated Neon Worker role",()=>{
  assert.match(runtimeGrants,/grant select on platform\.license_renewal_proposals to edusentia_runtime/i);
  assert.equal((runtimeGrants.match(/grant execute on function platform\./gi)||[]).length,4);
  assert.match(runtimeGrants,/grant execute on function platform\.save_license_renewal_proposal/);
  assert.match(runtimeGrants,/grant execute on function platform\.approve_license_renewal_proposal/);
  assert.match(runtimeGrants,/grant execute on function platform\.cancel_license_renewal_proposal/);
  assert.match(runtimeGrants,/grant execute on function platform\.issue_approved_license_renewal/);
  assert.doesNotMatch(runtimeGrants,/grant (insert|update|delete|truncate|all) on platform\.license_renewal_proposals/i);
  assert.doesNotMatch(runtimeGrants,/grant .* to public/i);
  assert.match(runtimeGrants,/installed_0025l_required/);
  assert.match(deployGate,/0025m_license_renewal_runtime_grants/);
  assert.match(deployGate,/has_function_privilege\('edusentia_worker_login'/);
  assert.match(deployGate,/not has_table_privilege\('edusentia_worker_login'/);
  assert.match(deployGate,/LICENSE_RENEWAL_DATABASE_URL/);
});

test("refreshing Licensing never duplicates renewal code or draft event listeners",async()=>{
 const counts={add:0,remove:0,live:new Map(),reads:0};
 const panel={
   innerHTML:"",
   addEventListener(type,fn){counts.add++;counts.live.set(type,fn);},
   removeEventListener(type,fn){
     counts.remove++;
     if(counts.live.get(type)===fn)counts.live.delete(type);
   }
 };
 const ctx={window:{EdusentiaApi:{platformRenewalProposals:async()=>{counts.reads++;return{proposals:[]};}}},console};
 vm.runInNewContext(ui,ctx);
 await ctx.window.EdusentiaRenewalCenter.mount(panel,{tenants:[tenant]});
 await ctx.window.EdusentiaRenewalCenter.mount(panel,{tenants:[tenant]});
 assert.equal(counts.add,2,"exactly one click and one submit listener");
 assert.equal(counts.remove,0);
 assert.equal(counts.live.size,2);
 assert.equal(counts.reads,2,"refresh must still fetch current state");
 const replacement={
   innerHTML:"",
   addEventListener(type,fn){counts.add++;counts.live.set("new:"+type,fn);},
   removeEventListener(type,fn){counts.remove++;}
 };
 await ctx.window.EdusentiaRenewalCenter.mount(replacement,{tenants:[tenant]});
 assert.equal(counts.remove,2,"old root listeners must be detached");
 assert.equal(counts.add,4,"new root must receive exactly one handler per action");
});

test("renewal workspace metric cards are scoped and responsive; tables stay keyboard scrollable",async()=>{
 const {panel}=await renderWith([], [tenant]);
 assert.match(panel.innerHTML,/class="pa-panel pa-renewal-centre"/);
 assert.equal((panel.innerHTML.match(/class="pa-metric"/g)||[]).length,3);
 assert.match(panel.innerHTML,/role="region" tabindex="0" aria-label="Active school licences"/);
 assert.match(renewalStyle,/\.pa-renewal-centre \.pa-metric-grid\s*\{/);
 assert.match(renewalStyle,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
 assert.match(renewalStyle,/@media\(max-width:800px\)/);
 assert.match(renewalStyle,/@media\(max-width:520px\)/);
 assert.match(renewalStyle,/overflow-x:auto/);
 assert.match(renewalStyle,/max-height:none/);
 assert.doesNotMatch(renewalStyle,/^\.pa-metric\s*\{/m,"Do not alter metric styling outside the renewal centre");
 const cssTag='license-renewal-centre.css?v=renewal-hero-flow-v3';
 assert.ok(platformHtml.includes(cssTag),"Renewal CSS must be linked in Platform Admin");
 assert.ok(platformHtml.indexOf(cssTag)>platformHtml.indexOf("enterprise-design-system.css"),"Renewal styling must follow shared design system");
 assert.ok(platformHtml.includes("license-renewal-centre.js?v=renewal-layout-v2"),"Updated JS must invalidate cached renewal markup");
});

test("Licensing blue E-banner is nonsticky at every viewport while other page headers stay sticky",()=>{
 assert.match(platform,/variant==="licensing"\?" pa-licensing-head":""/);
 assert.match(platform,/pageHead\("Licensing","Academic-term and academic-year licence authorization codes","","licensing"\)/);
 assert.match(renewalStyle,/\.eds-enterprise-ui #paContent \.pa-page-head\.pa-licensing-head\s*\{\s*position:static;/);
 assert.match(headerStyle,/\.eds-enterprise-ui #paContent \.pa-page-head\s*\{[\s\S]*?z-index:12;/);
 assert.ok(platformHtml.includes("enterprise-sticky-headers-v7.css?v=20261203-sticky-v7"),
   "Platform HTML must preserve school/platform sticky header URL parity");
 assert.ok(platformHtml.includes("platform-saas-admin.js?v=platform-licensing-flow-v1"),
   "Platform HTML must invalidate the previous unscoped Licensing header cache");
});

test("production release workflow closes owner schema heredoc without Bash indentation errors",()=>{
 const start=deployGate.indexOf('renewal_verified="$(psql');
 const end=deployGate.indexOf("Owner-installed renewal schema and least-privilege RPCs verified.",start);
 assert.ok(start>=0&&end>start,"owner migration preflight must remain installed");
 const segment=deployGate.slice(start,end);
 assert.match(segment,/<<'SQL'/);
 assert.match(segment,/^          SQL$/m,
   "YAML must strip ten spaces so SQL heredoc terminator begins at column zero in Bash");
 assert.doesNotMatch(segment,/^            SQL$/m,
   "indentation within the run script must not break the SQL heredoc");
 assert.match(segment,/Owner-issued renewal schema verification query failed/);
});

test("disposable CI-only migration and lifecycle gates preserve production owner security",()=>{
 const installer=fs.readFileSync("database/install-master.sh","utf8");
 const smoke=fs.readFileSync(".github/workflows/schema-smoke.yml","utf8");
 const lifecycle=fs.readFileSync("database/synthetic-school-lifecycle-smoke.sh","utf8");
 assert.match(installer,/EDUSENTIA_CI_RUNTIME_SMOKE/);
 assert.match(installer,/GITHUB_ACTIONS/);
 assert.match(installer,/edusentia_ci_\*/);
 assert.match(installer,/ci_user.*edusentia_runtime/);
 assert.match(smoke,/EDUSENTIA_CI_RUNTIME_SMOKE=1/);
 assert.match(smoke,/master_renewal_runtime_grants_require_owner/);
 assert.match(runtimeGrants,/current_user<>'edusentia_owner' and current_user<>'postgres'/);
 assert.match(lifecycle,/create database "\$db_name" owner edusentia_provisioner/);
 assert.match(lifecycle,/grant connect,create,temp on database "\$db_name" to edusentia_runtime/);
 assert.match(lifecycle,/grant usage,create on schema public to edusentia_runtime/);
});
