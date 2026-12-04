import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const source=fs.readFileSync("worker/src/school-access.ts","utf8");
const js=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const policy=vm.runInNewContext(
  js+"\n({decideSchoolAccess,restrictedRouteAllowed})",
  {Date,Number,String,Boolean,JSON},
  {filename:"school-access-policy.test.cjs"}
);
const {decideSchoolAccess,restrictedRouteAllowed}=policy;
const now=new Date("2026-12-04T19:00:00.000Z");
const control={
  status:"active",
  database_state:"isolated_ready",
  license_status:"active",
  license_started_at:"2026-09-01T00:00:00.000Z",
  license_expires_at:"2027-08-31T23:59:59.000Z",
  plan_code:"professional"
};
const decision=(patch={})=>decideSchoolAccess({...control,...patch},now);

test("approved, provisioned and unexpired licensed school has full access",()=>{
  assert.equal(decision().mode,"full");
});
test("unapproved, suspended, unprovisioned and missing tenants cannot access data",()=>{
  for(const patch of [
    {status:"provisioning"},
    {status:"suspended"},
    {status:"denied"},
    {status:"cancelled"},
    {database_state:"failed"}
  ]){
    const a=decision(patch);
    assert.equal(a.mode,"restricted");
    assert.equal(a.canPurchase,false);
    assert.equal(a.canActivate,false);
    assert.equal(restrictedRouteAllowed("POST","/api/billing/checkout","system_admin",a),false);
  }
  assert.equal(decideSchoolAccess(null,now).mode,"restricted");
});
test("newly registered schools cannot bypass paid activation through an auto-issued Starter licence",()=>{
  const unpaid=decision({requires_paid_activation:true,paid_activation_active:false});
  assert.equal(unpaid.mode,"restricted");
  assert.equal(unpaid.reason,"awaiting_activation");
  assert.equal(unpaid.canPurchase,true);
  const paid=decision({requires_paid_activation:true,paid_activation_active:true});
  assert.equal(paid.mode,"full");
  // Legacy licences are preserved until a separate authorized migration.
  assert.equal(decision({requires_paid_activation:false,paid_activation_active:false}).mode,"full");
});
test("expired, missing, future and unactivated licences restrict every school role",()=>{
  for(const patch of [
    {license_expires_at:"2026-12-04T19:00:00Z"},
    {license_expires_at:"2026-11-30T00:00:00Z"},
    {license_expires_at:null},
    {license_started_at:"2026-12-05T00:00:00Z"},
    {license_status:"pending_activation"},
    {license_status:"revoked"}
  ]){
    const a=decision(patch);
    assert.equal(a.mode,"restricted",JSON.stringify(patch));
    for(const role of ["system_admin","principal","class_teacher","subject_teacher","accountant","student"]){
      assert.equal(restrictedRouteAllowed("GET","/api/bootstrap",role,a),false);
      assert.equal(restrictedRouteAllowed("POST","/api/compat/rpc/save_student",role,a),false);
      assert.equal(restrictedRouteAllowed("POST","/api/teaching-library/upload/scheme",role,a),false);
      assert.equal(restrictedRouteAllowed("POST","/api/sba-scores/record",role,a),false);
      assert.equal(restrictedRouteAllowed("GET","/api/backup/download",role,a),false);
    }
  }
});
test("only the approved school system administrator may purchase, verify, view licence or activate",()=>{
  const a=decision({license_status:"pending_activation"});
  for(const [method,path] of [
    ["GET","/api/billing/catalog"],
    ["GET","/api/license/status"],
    ["POST","/api/billing/checkout"],
    ["POST","/api/billing/verify"],
    ["POST","/api/license/activate"]
  ])assert.equal(restrictedRouteAllowed(method,path,"system_admin",a),true,path);
  for(const role of ["principal","accountant","class_teacher","subject_teacher","student"]){
    assert.equal(restrictedRouteAllowed("GET","/api/billing/catalog",role,a),false);
    assert.equal(restrictedRouteAllowed("POST","/api/license/activate",role,a),false);
  }
});
test("production commercial gate stays OFF, synthetic-only staging gate must fail closed",()=>{
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.SCHOOL_ACCESS_GATE_ENABLED,"true");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.env.staging.vars.PAYSTACK_LIVE_APPROVED,"false");
});
test("synthetic school may enroll in MFA before paid activation but cannot manage users or academic operations",()=>{
  // Matches the isolated Neon QA control record after protected admin bootstrap.
  const pending=decideSchoolAccess({
    status:"active",database_state:"isolated_ready",
    license_status:"pending_activation",requires_paid_activation:true,
    paid_activation_active:false,plan_code:"starter",
    license_started_at:null,license_expires_at:null
  },now);
  assert.equal(pending.mode,"restricted");
  assert.equal(pending.reason,"awaiting_activation");
  for(const denied of [
    ["POST","/api/compat/functions/admin-user-management"],
    ["POST","/api/compat/functions/directory-user-management"],
    ["POST","/api/compat/rpc/school_records_save"],
    ["GET","/api/bootstrap"],
    ["POST","/api/sba-scores/record"],
    ["POST","/api/teaching-library/upload/scheme"]
  ])assert.equal(restrictedRouteAllowed(denied[0],denied[1],"system_admin",pending),false,denied[1]);
  for(const allowed of [
    ["GET","/api/billing/catalog"],
    ["GET","/api/license/status"],
    ["POST","/api/license/activate"]
  ])assert.equal(restrictedRouteAllowed(allowed[0],allowed[1],"system_admin",pending),true,allowed[1]);
  assert.equal(restrictedRouteAllowed("POST","/api/compat/functions/admin-user-management","class_teacher",pending),false);
  // Login, MFA, session and logout routes are processed prior to this authenticated
  // school business API gate and remain accessible when a licence is pending.
  const routes=fs.readFileSync("worker/src/routes.ts","utf8");
  assert.match(routes,/completeMfa\(env,/);
  assert.match(routes,/const ctx=await authed\(request,env\)/);
  assert.ok(routes.indexOf("completeMfa(env,") < routes.indexOf("const ctx=await authed(request,env)"));
  assert.match(routes,/restrictedRouteAllowed\(method,p,ctx.role,access\)/);
});

test("signed backup and restore transfer paths also re-check school access",()=>{
 for(const file of ["worker/src/backup-service.ts","worker/src/restore-service.ts"]){
   const src=fs.readFileSync(file,"utf8");
   assert.match(src,/SCHOOL_ACCESS_GATE_ENABLED==="true"/);
   assert.match(src,/schoolAccessForTenantId\(env,String\(payload\.tenantId\|\|""\)\)/);
   assert.match(src,/if\(access\.mode!=="full"\)return new Response\("School access restricted"/);
 }
});
test("new applicant emails are preserved only after approval, while legacy tenants remain grandfathered",()=>{
 const migration=fs.readFileSync("database/migrations/0025h_registration_contact_email.sql","utf8");
 assert.match(migration,/requires_paid_activation boolean not null default false/);
 assert.match(migration,/v_admin_email:=lower\(trim\(r\.contact_email\)\)/);
 assert.match(migration,/plan_code,requires_paid_activation,license_status/);
 assert.match(migration,/'starter',true,'pending_activation'/);
 assert.doesNotMatch(migration,/update platform\.tenant_control set requires_paid_activation=true/);
});

test("legacy School User Management cannot bypass the pending-licence gate",()=>{
  const routes=fs.readFileSync("worker/src/routes.ts","utf8");
  const gate=routes.indexOf('if(env.SCHOOL_ACCESS_GATE_ENABLED==="true"&&!allowOwnRequiredPasswordChange)');
  const legacy=routes.indexOf("return json(await handleLegacyIdentityFunction(");
  assert.ok(gate>0&&legacy>gate,"The licence gate must execute before any legacy account management.");
  assert.match(routes,/const allowOwnRequiredPasswordChange=Boolean\(passwordChangeRequired&&/);
  assert.match(routes,/legacyIdentity\?\.\[1\]==="admin-user-management"/);
  assert.match(routes,/String\(identityBody\?\.action\|\|""\)==="complete_own_required_password_change"/);
  assert.match(routes,/if\(passwordChangeRequired&&!allowOwnRequiredPasswordChange/);
  assert.match(routes,/if\(method==="POST"&&legacyIdentity\)\{\s*return json\(await handleLegacyIdentityFunction/);
});
