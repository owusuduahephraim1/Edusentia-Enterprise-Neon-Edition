import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const source=fs.readFileSync("worker/src/provisioning.ts","utf8");
const stripped=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const TENANT_ID="11111111-1111-4111-8111-111111111111";
const REG_ID="22222222-2222-4222-8222-222222222222";
const T={
 tenant_id:TENANT_ID,registration_id:REG_ID,tenant_code:"QAB-000001",
 school_name:"Synthetic Approved Basic/JHS",status:"provisioning",
 database_state:"creating",database_name:null,
 admin_email:"qa-admin@synthetic.invalid",
 institution_type:"basic_jhs",public_school_code:"QAB26",plan_code:"starter",
 license_started_at:"2026-12-01T00:00:00.000Z",
 license_expires_at:"2027-09-30T00:00:00.000Z"
};
function harness({verified=true,emailMatches=true,alreadyReady=false,loginEnabled=true,transferred=false}={}){
  const events=[];
  const state={transferred};
  const tenant={...T,...(alreadyReady?{database_state:"isolated_ready",
    database_name:"edusentia_qab_000001"}:{})};
  const credential={email_normalized:emailMatches?tenant.admin_email:"different@synthetic.invalid",
    password_hash:"synthetic-scrypt-hash",password_salt:"synthetic-salt",
    credential_transferred_at:state.transferred?"2026-12-11T00:00:00Z":null};
  const master=async(strings,...values)=>{
    const query=strings.join("?").replace(/\s+/g," ").trim().toLowerCase();
    events.push({kind:"master",query,values:values.map(v=>String(v))});
    if(query.includes("from platform.tenant_control"))return [tenant];
    if(query.includes("from platform.registration_applicant_accounts"))return verified?[{...credential,
      credential_transferred_at:state.transferred?"2026-12-11T00:00:00Z":null}]:[];
    if(query.startsWith("update platform.registration_applicant_accounts")){
      state.transferred=true;return [];
    }
    throw Error("Unexpected synthetic master query: "+query);
  };
  const tenantSql=async(strings,...values)=>{
    const query=strings.join("?").replace(/\s+/g," ").trim().toLowerCase();
    events.push({kind:"tenant",query});
    if(query.includes("app.platform_health_snapshot"))return [{result:{ok:true}}];
    if(query.includes("app.configure_student_public_school_code"))return [{result:{ok:true}}];
    if(query.includes("authn.platform_set_initial_password_by_email"))return [{result:{ok:true}}];
    throw Error("Unexpected synthetic tenant query: "+query);
  };
  const context={Error,String,JSON,Number,Object,Boolean,Promise,
    db:()=>master,
    tenantDb:()=>tenantSql,
    inspectTenantRelease:async()=>({ready:true}),
    tenantDatabaseName:()=>{events.push({kind:"created_name"});return "edusentia_qab_000001";},
    validateDatabaseName:x=>x,
    neon:()=>{events.push({kind:"neon_provisioner_invoked"});throw Error("No real database access");}};
  const {provisionIsolatedTenant}=vm.runInNewContext(
    stripped+"\n({provisionIsolatedTenant})",context);
  return {run:()=>provisionIsolatedTenant({
    SCHOOL_APPLICANT_LOGIN_ENABLED:loginEnabled?"true":"false",
    PROVISIONER_DATABASE_URL:"synthetic-never-connected",
    TENANT_TEMPLATE_DATABASE:"edusentia_tenant_template"},TENANT_ID,"synthetic-actor"),
    events,state};
}
test("unverified applicant is blocked before any CREATE DATABASE or master update",async()=>{
  const h=harness({verified:false});
  await assert.rejects(h.run(),e=>e.code==="applicant_not_verified"&&e.status===409);
  assert.equal(h.events.length,2);
  assert.ok(h.events.every(e=>e.kind==="master"&&e.query.startsWith("select")));
  assert.equal(h.events.some(e=>e.kind==="neon_provisioner_invoked"),false);
});
test("verified credentials must belong to the exact approved school administrator",async()=>{
  const h=harness({verified:true,emailMatches:false});
  await assert.rejects(h.run(),e=>e.code==="applicant_not_verified");
  assert.ok(h.events.every(e=>e.kind==="master"&&e.query.startsWith("select")));
});
test("existing ready tenant transfers only verified hash and preserves MFA, never plain password",async()=>{
  const h=harness({alreadyReady:true});
  const result=await h.run();
  assert.equal(result.ok,true);
  assert.equal(result.alreadyReady,true);
  assert.equal(h.state.transferred,true);
  const update=h.events.filter(e=>e.query?.startsWith("update platform.registration_applicant_accounts"));
  const transfer=h.events.filter(e=>e.query?.includes("authn.platform_set_initial_password_by_email"));
  assert.equal(update.length,1);
  assert.equal(transfer.length,1);
  assert.ok(h.events.findIndex(e=>e.query?.includes("from platform.registration_applicant_accounts"))<
    h.events.findIndex(e=>e.query?.includes("authn.platform_set_initial_password_by_email")));
  assert.equal(h.events.filter(e=>e.kind==="neon_provisioner_invoked").length,0);
  const again=await h.run();
  assert.equal(again.ok,true);
  assert.equal(h.events.filter(e=>e.query?.includes("authn.platform_set_initial_password_by_email")).length,1);
});
test("legacy staging path without applicant identity flag does not require applicant credentials",async()=>{
  const h=harness({verified:false,alreadyReady:true,loginEnabled:false});
  assert.equal((await h.run()).alreadyReady,true);
  assert.equal(h.events.filter(e=>e.query?.includes("from platform.registration_applicant_accounts")).length,0);
});
test("verification occurs before all mutation and database creation paths and MFA remains mandatory",()=>{
  const check=source.indexOf('const applicant=env.SCHOOL_APPLICANT_LOGIN_ENABLED');
  const mutate=source.indexOf('update platform.provisioning_jobs');
  const create=source.indexOf('create database');
  assert.ok(check>0&&mutate>check&&create>check);
  assert.match(source,/await verifiedApplicantBeforeProvisioning\(master,t\)/);
  assert.match(source,/credential_transferred_at\)return false/);
  const tenant=fs.readFileSync("database/tenant-template/0020_tenant_runtime_parity.sql","utf8");
  assert.match(tenant,/mfa_required\)\s*values\(p_tenant_id,v_user_id,'system_admin','active',true\)/);
  const gating=fs.readFileSync("worker/wrangler.jsonc","utf8");
  const cfg=JSON.parse(gating);
  assert.equal(cfg.env.staging.vars.SCHOOL_ACCESS_GATE_ENABLED,"true");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
});
