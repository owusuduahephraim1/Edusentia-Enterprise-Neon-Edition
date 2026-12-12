import test from "node:test";
import assert from "node:assert/strict";
import {assertStagingAuditScope,inspectStagingVersion,auditStagingReadOnly} from "../scripts/launch-applicant-staging-readonly-audit.mjs";

const id="11111111-1111-4111-8111-111111111111";
const root="https://api.cloudflare.com/client/v4/accounts/"+"a".repeat(32)+"/workers/scripts/edusentia-enterprise-neon-api-staging";
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 EDUSENTIA_LAUNCH_QA_ACTION:"AUDIT_BOTH_READ_ONLY",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
 CLOUDFLARE_API_TOKEN:"synthetic-read-only-token-123456789"
};
const settings=()=>{
 const b=(name,type,text)=>({name,type,...(text!==undefined?{text}:{})});
 return [
  b("DATABASE_URL","secret_text"),
  b("RESEND_API_KEY","secret_text"),
  b("TURNSTILE_SECRET","secret_text"),
  b("PROVISIONER_DATABASE_URL","secret_text"),
  b("EMAIL_FROM","plain_text","Edusentia <no-reply@notify.edusentia.com>"),
  b("APP_ORIGIN","plain_text","https://edusentia-library-staging.pages.dev"),
  b("APPLICANT_SETUP_URL","plain_text","https://edusentia-library-staging.pages.dev/applicant-setup.html"),
  b("SCHOOL_ACCESS_GATE_ENABLED","plain_text","true"),
  b("BILLING_CHECKOUT_ENABLED","plain_text","false"),
  b("PAYSTACK_MODE","plain_text","disabled"),
  b("PAYSTACK_LIVE_APPROVED","plain_text","false")
 ];
};
const version=(bindings=settings())=>({id,resources:{bindings}});
const deployment=()=>({success:true,result:{deployments:[{
 id:"22222222-2222-4222-8222-222222222222",created_on:"2026-12-09T12:00:00.000Z",
 versions:[{version_id:id,percentage:100}]
}]}});
test("correct staging flags and protected Resend + Turnstile accept metadata only",()=>{
 assert.equal(inspectStagingVersion(version(),id).senderPresent,true);
 assert.equal(inspectStagingVersion(version(),id).applicantActivationEnabled,false);
 assert.throws(()=>assertStagingAuditScope({...env,GITHUB_REF:"refs/heads/staging"}),/STAGING_AUDIT_SCOPE_DENIED/);
});
test("missing sender, absent captcha, wrong canonical host and enabled billing are rejected",()=>{
 for(const key of ["RESEND_API_KEY","TURNSTILE_SECRET","EMAIL_FROM"]){
  assert.throws(()=>inspectStagingVersion(version(settings().filter(x=>x.name!==key)),id));
 }
 for(const [name,text] of [
  ["APP_ORIGIN","https://app.edusentia.com"],
  ["APPLICANT_SETUP_URL","https://attacker.example.test/applicant-setup.html"],
  ["BILLING_CHECKOUT_ENABLED","true"],
  ["PAYSTACK_MODE","live"],
  ["PAYSTACK_LIVE_APPROVED","true"]
 ]){
   const b=settings();b.find(x=>x.name===name).text=text;
   assert.throws(()=>inspectStagingVersion(version(b),id));
 }
 const bad=settings();bad.push({name:"SCHOOL_APPLICANT_LOGIN_ENABLED",type:"plain_text",text:"true"});
 assert.throws(()=>inspectStagingVersion(version(bad),id),/STAGING_APPLICANT_ACTIVATION_NOT_AUTHORIZED/);
});
test("read-only audit inspects current Worker versions and verifies unchanged deployment",async()=>{
 const requests=[];
 const result=await auditStagingReadOnly({env,fetcher:async(url,options)=>{
  requests.push({url,method:options.method,redirect:options.redirect});
  assert.ok(url.startsWith(root+"/"));
  if(url.endsWith("/deployments"))return {ok:true,json:async()=>deployment()};
  if(url.endsWith("/versions/"+id))
   return {ok:true,json:async()=>({success:true,result:version()})};
  throw Error("Unexpected synthetic URL");
 }});
 assert.equal(result.outcome,"STAGING_BINDING_AUDIT_PASSED");
 assert.equal(result.realEmailDeliveryVerified,false);
 assert.equal(result.databaseSecretTargetIndependentlyAttested,false);
 assert.equal(result.commercialReleaseApproved,false);
 assert.equal(result.madeProviderWrites,false);
 assert.equal(requests.length,3);
 assert.ok(requests.every(x=>x.method==="GET"&&x.redirect==="error"));
 assert.doesNotMatch(JSON.stringify(result),/synthetic-read-only-token/);
});
test("Cloudflare API failure remains closed without exposing private provider payload",async()=>{
 await assert.rejects(auditStagingReadOnly({env,fetcher:async()=>({
  ok:false,status:403,json:async()=>({message:"private-account-secret"})
 })}),/STAGING_CLOUDFLARE_HTTP_403/);
});

test("only combined audit accepts fully restricted owner QA login",async()=>{
 const bindings=settings().concat(
   ["SESSION_PEPPER","APPLICANT_QA_REGISTRATION_SECRET"].map(name=>({name,type:"secret_text"})),
   Object.entries({SCHOOL_APPLICANT_LOGIN_ENABLED:"true",TURNSTILE_TEST_MODE:"true",
     APPLICANT_QA_OWNER_INBOX:"info@edusentia.com",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"})
     .map(([name,text])=>({name,type:"plain_text",text})),
   {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-teacher-library-staging"});
 const fetcher=async url=>({ok:true,json:async()=>url.endsWith("/deployments")?
   deployment():{success:true,result:version(bindings)}});
 await assert.rejects(auditStagingReadOnly({env,fetcher}),/ACTIVATION_NOT_AUTHORIZED/);
 const audit=()=>auditStagingReadOnly({env,fetcher,allowProtectedLogin:true});
 assert.equal((await audit()).applicantActivationDisabled,false);
 bindings.find(x=>x.name==="APPLICANT_QA_OWNER_INBOX").text="other@example.test";
 await assert.rejects(audit(),/QA_BINDING_MISMATCH/);
});
