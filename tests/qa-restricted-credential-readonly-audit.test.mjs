import test from "node:test";
import assert from "node:assert/strict";
import {
 assertScope,validatePrivateQaUrl,verifyProvisionerRow,verifyRenewalRow,
 verifyQaConnection,assessWorkerBindings,audit,QaCredentialRefusal
} from "../scripts/qa-restricted-credential-readonly-audit.mjs";

const host="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const makeUrl=user=>"postgresql://"+user+":synthetic-only-not-a-secret@"+host+"/edusentia?sslmode=require";
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",GITHUB_REF:"refs/heads/main",
 GITHUB_EVENT_NAME:"workflow_dispatch",EDUSENTIA_QA_CREDENTIAL_ACTION:"ATTEST_ONLY_NO_WRITES",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"q".repeat(35),
 TEACHER_STAGING_EXPECTED_HOST:host,
 TEACHER_STAGING_PROVISIONER_NEON_URL:makeUrl("edusentia_provisioner_login"),
 LICENSE_RENEWAL_STAGING_NEON_URL:makeUrl("edusentia_worker_login")
};
const ident=(role)=>({project_id:"damp-bird-25634962",branch_id:"br-cool-sun-be6i7z3v",
 database_name:"edusentia",role_name:role});
const p={...ident("edusentia_provisioner_login"),
 is_provisioner_restricted:true,template_present:true,
 template_owner:"edusentia_provisioner",template_connections:false};
const r={...ident("edusentia_worker_login"),role_restricted:true,
 renewal_table_exists:true,can_read:true,no_direct_write:true,
 allowed_rpcs:4,renewal_migrations:2};
test("strict owner, main, approved action and protected Cloudflare metadata required",()=>{
 assert.doesNotThrow(()=>assertScope(env));
 for(const change of [
  {GITHUB_ACTOR:"someone-else"},
  {GITHUB_REPOSITORY:"attacker/repo"},{GITHUB_REF:"refs/heads/staging"},
  {GITHUB_EVENT_NAME:"pull_request"},
  {EDUSENTIA_QA_CREDENTIAL_ACTION:"INSTALL_SECRETS"},
  {CLOUDFLARE_ACCOUNT_ID:""},{CLOUDFLARE_API_TOKEN:""},
  {TEACHER_STAGING_EXPECTED_HOST:"ep-prod.c-7.us-east-2.aws.neon.tech"}
 ])assert.throws(()=>assertScope({...env,...change}),QaCredentialRefusal);
});
test("connection URLs must match exact QA host, branch role, database and TLS transport",()=>{
 assert.equal(validatePrivateQaUrl(env.TEACHER_STAGING_PROVISIONER_NEON_URL,"edusentia_provisioner_login"),true);
 for(const url of [
  "",makeUrl("edusentia_owner"),makeUrl("edusentia_runtime"),
  makeUrl("edusentia_provisioner_login").replace(host,"ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech"),
  makeUrl("edusentia_provisioner_login").replace("/edusentia?","/edusentia_tenant_template?"),
  makeUrl("edusentia_provisioner_login").replace("sslmode=require","sslmode=disable"),
  makeUrl("edusentia_provisioner_login").replace(".c-9.","-pooler.c-9."),
  makeUrl("edusentia_provisioner_login")+"&options=-c%20statement_timeout%3D0"
 ])assert.throws(()=>validatePrivateQaUrl(url,"edusentia_provisioner_login"),QaCredentialRefusal);
});
test("provisioner role accepts only exact QA positive proof and locked catalogue, not schema certification",()=>{
 assert.equal(verifyProvisionerRow(p).templateContentsCertified,false);
 for(const change of [
  {project_id:"calm-grass-25059501"},
  {branch_id:"prod-branch"},{database_name:"edusentia_qa_000001"},
  {role_name:"edusentia_owner"},{is_provisioner_restricted:false},
  {template_present:false},{template_owner:"edusentia_owner"},
  {template_connections:true}
 ])assert.throws(()=>verifyProvisionerRow({...p,...change}),QaCredentialRefusal);
});
test("renewal role requires four restricted functions and both migrations",()=>{
 assert.equal(verifyRenewalRow(r).approvedRpcs,4);
 for(const change of [
  {project_id:"prod"},{branch_id:"wrong"},{role_name:"edusentia_owner"},
  {role_restricted:false},{renewal_table_exists:false},{can_read:false},
  {no_direct_write:false},{allowed_rpcs:3},{renewal_migrations:1}
 ])assert.throws(()=>verifyRenewalRow({...r,...change}),QaCredentialRefusal);
});
test("query executes only fixed SELECT and checks live authenticated identity",async()=>{
 for(const [role,row] of [["edusentia_provisioner_login",p],["edusentia_worker_login",r]]){
  const x=await verifyQaConnection({connectionString:makeUrl(role),expectedRole:role,
    client:{query:async(sql,params)=>{assert.match(sql,/^select /);assert.deepEqual(params,[]);return [row];}}});
  assert.equal(x.identityVerified,true);
 }
 await assert.rejects(()=>verifyQaConnection({
  connectionString:makeUrl("edusentia_provisioner_login"),expectedRole:"edusentia_provisioner_login",
  client:{query:async()=>{throw Error("do not print provider password")}}}),QaCredentialRefusal);
});
function bindings(options={}){
 const base=[
  {name:"DATABASE_URL",type:"secret_text"},
  {name:"RESEND_API_KEY",type:"secret_text"},
  {name:"TURNSTILE_SECRET",type:"secret_text"},
  {name:"EMAIL_FROM",type:"plain_text",text:"Edusentia <no-reply@notify.edusentia.com>"},
  ...Object.entries({
   APP_ORIGIN:"https://edusentia-library-staging.pages.dev",
   APPLICANT_SETUP_URL:"https://edusentia-library-staging.pages.dev/applicant-setup.html",
   SCHOOL_ACCESS_GATE_ENABLED:"true",BILLING_CHECKOUT_ENABLED:"false",
   PAYSTACK_MODE:"disabled",PAYSTACK_LIVE_APPROVED:"false"
  }).map(([name,text])=>({name,type:"plain_text",text})),
  {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-teacher-library-staging"}
 ];
 if(options.withProvisioner)base.push({name:"PROVISIONER_DATABASE_URL",type:"secret_text"});
 if(options.withRenewal)base.push({name:"LICENSE_RENEWAL_DATABASE_URL",type:"secret_text"});
 return base;
}
test("binding audit distinguishes name/type presence from unknowable encrypted target",()=>{
 let b=assessWorkerBindings({resources:{bindings:bindings()}});
 assert.equal(b.provisionerBindingPresent,false);
 assert.equal(b.renewalBindingPresent,false);
 assert.equal(b.deployedProvisionerTargetAttested,false);
 b=assessWorkerBindings({resources:{bindings:bindings({withProvisioner:true,withRenewal:true})}});
 assert.equal(b.provisionerBindingPresent,true);
 assert.equal(b.renewalBindingPresent,true);
 assert.equal(b.deployedRenewalTargetAttested,false);
 assert.throws(()=>assessWorkerBindings({resources:{bindings:[
  ...bindings(),{name:"PROVISIONER_DATABASE_URL",type:"plain_text",text:"no"}
 ]}}),QaCredentialRefusal);
});
test("end-to-end audit uses only Cloudflare GET and SQL SELECT and never claims deployment",async()=>{
 const versionId="db2b86f2-659b-4879-b847-6081bce38cd5";
 const dep={success:true,result:{deployments:[{
  id:"sample-deployment",versions:[{version_id:versionId,percentage:100}]
 }]}};
 const cloud=async (url,opts)=>{
  assert.equal(opts.method,"GET");
  return {ok:true,json:async()=>url.endsWith("/deployments")?dep:{
   success:true,result:{id:versionId,resources:{bindings:bindings()}}
  }};
 };
 const result=await audit({env,fetcher:cloud,clients:{
  provisioner:{query:async()=>[p]},renewal:{query:async()=>[r]}
 }});
 assert.equal(result.providerWrites,0);
 assert.equal(result.databaseWrites,0);
 assert.equal(result.applicantGo,false);
 assert.equal(result.templateContentCertified,false);
 assert.equal(result.serving.provisionerBindingPresent,false);
 assert.doesNotMatch(JSON.stringify(result),/synthetic-only-not-a-secret/);
});
test("credential audit accepts only the protected owner login with isolated storage and payments off",async()=>{
 const {checkServingBindings}=await import("../scripts/qa-restricted-credential-readonly-audit.mjs");
 const id="db2b86f2-659b-4879-b847-6081bce38cd5";
 const list=bindings().concat(
   ["SESSION_PEPPER","APPLICANT_QA_REGISTRATION_SECRET"].map(name=>({name,type:"secret_text"})),
   Object.entries({SCHOOL_APPLICANT_LOGIN_ENABLED:"true",TURNSTILE_TEST_MODE:"true",
     APPLICANT_QA_OWNER_INBOX:"info@edusentia.com",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"})
     .map(([name,text])=>({name,type:"plain_text",text})));
 const check=()=>checkServingBindings({env,fetcher:async url=>({ok:true,json:async()=>({
   success:true,result:url.endsWith("/deployments")?{deployments:[{id:"single",versions:[{version_id:id,percentage:100}]}]}:
     {id,resources:{bindings:list}}
 })})});
 assert.equal((await check()).servingVersionId,id);
 for(const [name,value] of [["APPLICANT_QA_OWNER_INBOX","outside@example.test"],["PAYSTACK_MODE","live"],["OBJECTS","other"]]){
   const item=list.find(x=>x.name===name),field=name==="OBJECTS"?"bucket_name":"text",old=item[field];
   item[field]=value;
   await assert.rejects(check(),QaCredentialRefusal);
   item[field]=old;
 }
});
