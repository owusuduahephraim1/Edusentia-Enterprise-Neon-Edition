import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {
 APPROVED_VERSION,resolveServing,attestPublicServing,validateRenewals,
 validateAuditScope,runPostRelease
} from "../scripts/public-ghs-postrelease-audit.mjs";
import {BASELINE_VERSION} from "../scripts/frihands-gh2-build-frozen-candidate.mjs";
import {HASH} from "../scripts/public-ghs-candidate-metadata.mjs";
const deployId="00000000-1111-4222-8333-444444444444";
const accountId="a".repeat(32),token="synthetic-cloudflare-token-not-real";
const base={
 deployments:[{id:deployId,created_on:"2026-12-12T22:10:15Z",
  versions:[{version_id:APPROVED_VERSION,percentage:100}]}]
};
const secrets=["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER",
 "RESEND_API_KEY","EMAIL_FROM","TURNSTILE_SECRET","PAYSTACK_SECRET_KEY",
 "PAYSTACK_WEBHOOK_SECRET"].map(name=>({name,type:"secret_text"}));
const unchanged={
 APP_ORIGIN:"https://app.edusentia.com",
 ADDITIONAL_APP_ORIGINS:"",
 APP_BASE_PATH:"/Edusentia-Enterprise-Neon-Edition",
 APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
 SESSION_COOKIE_NAME:"__Host-edusentia_session",
 TENANT_TEMPLATE_DATABASE:"edusentia_tenant_template"
};
const required={
 SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
 BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",
 PAYSTACK_LIVE_APPROVED:"true",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
 PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
 PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
 PAYSTACK_COMMERCIAL_PRICE_SHA256:HASH,
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
 PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:""
};
const pb=vals=>Object.entries(vals).map(([name,text])=>({name,type:"plain_text",text}));
const resources=[{name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"},
 {name:"AI",type:"ai"}];
const frozen={id:BASELINE_VERSION,bindings:[...secrets,...resources,...pb(unchanged)]};
const live={id:APPROVED_VERSION,bindings:[...secrets,...resources,...pb(unchanged),...pb(required)]};
function cfMock({d1=base,d2=d1,version=live,baseline=frozen,status=200}={}){
 const calls=[];let deployed=0;
 return {calls,fetcher:async (url,options)=>{
  const u=new URL(url);calls.push({path:u.pathname,method:options.method});
  let result;
  if(u.pathname.endsWith("/deployments"))result=++deployed===1?d1:d2;
  else if(u.pathname.endsWith("/versions/"+APPROVED_VERSION))result=version;
  else if(u.pathname.endsWith("/versions/"+BASELINE_VERSION))result=baseline;
  else throw Error("SYNTHETIC_ENDPOINT_UNEXPECTED");
  return {status,json:async()=>({success:status===200,result})};
 }};
}
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 PUBLIC_GHS_POSTRELEASE_ACTION:"AUDIT_PUBLIC_GHS_POSTRELEASE_READONLY",
 CLOUDFLARE_ACCOUNT_ID:accountId,CLOUDFLARE_API_TOKEN:token,
 OWNER_DATABASE_URL:"postgresql://edusentia_owner:synthetic@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require",
 GHS_STARTER_TERM_MINOR:"200",GHS_STARTER_YEAR_MINOR:"500",
 GHS_PROFESSIONAL_TERM_MINOR:"200",GHS_PROFESSIONAL_YEAR_MINOR:"1000",
 GHS_ENTERPRISE_TERM_MINOR:"200",GHS_ENTERPRISE_YEAR_MINOR:"2000",
 PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_synthetic_key"
};
const licences=[
 {code:"FEC-000004",plan:"starter",status:"active",
  expiry:"2026-12-17T23:59:59.999Z",graceDays:7,isolated:true},
 {code:"NIS-000001",plan:"professional",status:"active",
  expiry:"2026-12-18T23:59:59.999Z",graceDays:0,isolated:true}
];
test("Resolve exactly one commercial version at 100% from newest deployment",()=>{
 assert.equal(resolveServing(base).versionId,APPROVED_VERSION);
 assert.equal(resolveServing({...base,deployments:[...base.deployments,
  {id:"11111111-2222-4333-8444-555555555555",
  created_on:"2026-12-12T20:48:00Z",
  versions:[{version_id:BASELINE_VERSION,percentage:100}]}]}).versionId,APPROVED_VERSION);
 for(const d of [
  {deployments:[]},
  {deployments:[{...base.deployments[0],versions:[
   {version_id:APPROVED_VERSION,percentage:50},
   {version_id:BASELINE_VERSION,percentage:50}]}]},
  {deployments:[{...base.deployments[0],versions:[{version_id:APPROVED_VERSION,percentage:99}]}]},
  {deployments:[...base.deployments,{...base.deployments[0],id:"11111111-2222-4333-8444-555555555555"}]}
 ])assert.throws(()=>resolveServing(d),/PUBLIC_GHS_POSTRELEASE_/);
});
test("Attest original config, live price SHA, protected secret names and serving version with GET only",async()=>{
 const mock=cfMock();
 const report=await attestPublicServing(env,{fetcher:mock.fetcher});
 assert.equal(report.versionId,APPROVED_VERSION);
 assert.equal(report.trafficPercentage,100);
 assert.equal(report.originalRollback,BASELINE_VERSION);
 assert.equal(report.approvedPricePinned,true);
 assert.equal(mock.calls.length,4);
 assert(mock.calls.every(x=>x.method==="GET"));
});
test("Refuse unintended version rollback, modified price and concurrent promotion",async()=>{
 const notLive=cfMock({d1:{deployments:[{...base.deployments[0],
  versions:[{version_id:BASELINE_VERSION,percentage:100}]}]}});
 await assert.rejects(attestPublicServing(env,{fetcher:notLive.fetcher}),
 /UNRECOGNIZED_SERVING_COMMERCIAL_VERSION/);
 const mismatch=structuredClone(live);
 mismatch.bindings.find(x=>x.name==="PAYSTACK_COMMERCIAL_PRICE_SHA256").text="0".repeat(64);
 await assert.rejects(attestPublicServing(env,{fetcher:cfMock({version:mismatch}).fetcher}),
 /PUBLIC_GHS_METADATA_UNAUTHORIZED_FLAG/);
 const changed=cfMock({d2:{deployments:[{...base.deployments[0],
  id:"11111111-2222-4333-8444-555555555555"}]}});
 await assert.rejects(attestPublicServing(env,{fetcher:changed.fetcher}),
 /SERVING_DEPLOYMENT_CHANGED_DURING_AUDIT/);
});
test("Read-only scope requires owner main and rejects deployment action",()=>{
 assert.equal(validateAuditScope(env),true);
 assert.equal(validateAuditScope({...env,GITHUB_EVENT_NAME:"push"}),true);
 for(const patch of [
  {GITHUB_REF:"refs/heads/feature"},
  {GITHUB_ACTOR:"another"},
  {PUBLIC_GHS_POSTRELEASE_ACTION:"AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE"}
 ])assert.throws(()=>validateAuditScope({...env,...patch}),/OWNER_MAIN_READONLY_REQUIRED/);
});
test("Licence expiry review never extends dates or invents grace coverage",()=>{
 const now=Date.parse("2026-12-12T22:15:00Z");
 const v=validateRenewals(licences,now);
 assert.equal(v[0].code,"FEC-000004");assert.equal(v[0].graceDays,7);
 assert.equal(v[1].code,"NIS-000001");assert.equal(v[1].graceDays,0);
 assert.equal(v[0].daysRemaining,6);
 for(const bad of [
  licences.slice(0,1),
  [licences[0],{...licences[1],isolated:false}],
  [licences[0],{...licences[1],expiry:"malformed"}]
 ])assert.throws(()=>validateRenewals(bad,now),/PUBLIC_GHS_POSTRELEASE_/);
});
test("End to end synthetic post-release audit keeps financial payout pending and customer licences unchanged",async()=>{
 const prices=[
  ["enterprise","academic_term",200],["enterprise","academic_year",2000],
  ["professional","academic_term",200],["professional","academic_year",1000],
  ["starter","academic_term",200],["starter","academic_year",500]
 ].map(([plan_code,period_type,amount_minor])=>({plan_code,period_type,amount_minor,currency:"GHS",enabled:true}));
 const master={
  identity:true,nipe:true,fec:true,unverified_paid_licences:0,
  prices
 };
 const order={
  reference:"EDS-11111111-2222-4333-8444-555555555555",providerId:"1234567890",
  amount:200,currency:"GHS",status:"active",verified:true,tenantCount:1
 };
 const eId="665f1c2a9d1e4b0012a3c4d5";
 const get=async(path)=>{
  if(path==="/transaction/verify/"+order.reference)return {data:{
   domain:"live",status:"success",reference:order.reference,
   id:1234567890,amount:200,currency:"GHS"}};
  if(path==="/integration/webhooks/events/lookup?reference=1234567890")
   return {data:{_id:eId}};
  if(path==="/integration/webhooks/events/"+eId)return {data:{
   domain:"live",event_name:"charge.success",category_row_id:1234567890,
   status:"Delivered",response_code:200,
   webhook_url:"https://api.edusentia.com/api/billing/paystack/webhook",
   event_payload:{event:"charge.success",data:{reference:order.reference}}
  }};
  if(path==="/settlement?perPage=50&from=2026-12-11T00%3A00%3A00.000Z")
   return {data:[],meta:{pageCount:1}};
  throw Error("UNKNOWN_PAYSTACK_PATH");
 };
 const query=([_,sql])=>{
  if(sql.includes("unverified_paid_licences"))return JSON.stringify(master);
  if(sql.includes("'providerId'"))return JSON.stringify(order);
  if(sql.includes("license_expires_at"))return JSON.stringify(licences);
  throw Error("unexpected SQL");
 };
 const result=await runPostRelease(env,{
  query,cloudflareAudit:async()=>({ok:true,versionId:APPROVED_VERSION,
   trafficPercentage:100,approvedPricePinned:true}),
  providerGet:get,health:async()=>({ok:true,anonymousDenied:true}),
  now:()=>Date.parse("2026-12-12T22:15:00Z")
 });
 assert.equal(result.ok,true);
 assert.equal(result.payoutStatus,"not_yet_batched");
 assert.equal(result.bankDepositCertified,false);
 assert.equal(result.noCustomerTransactionInitiated,true);
 assert.equal(result.licences.length,2);
});
