import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

// Exercise the real route entry and its applicant-registration fallback offline.
// The test never calls Neon, Resend, Turnstile, a Worker URL, or any provider.
const src=fs.readFileSync("worker/src/platform-routes.ts","utf8");
const begin=src.indexOf("export async function platformRoute(");
const next=src.indexOf("  const schoolCode=p.match(",begin);
assert.ok(begin>=0&&next>begin,"Cannot locate platform registration routing in actual source");
const extracted=src.slice(begin,next)+"  return null;\n}";
const js=stripTypeScriptTypes(extracted,{mode:"transform"}).replace(/^export /,"");

function offlineRoute(applicantResponse=null){
  const called={billing:0,transfer:0,applicant:0};
  const platformRoute=vm.runInNewContext(js+"\nplatformRoute",{
    URL,Promise,
    db:()=>({fake:true}),
    handleBillingWebhook:async()=>{called.billing++;return null;},
    handlePlatformPackageTransfer:async()=>{called.transfer++;return null;},
    handleApplicantOnboarding:async()=>{called.applicant++;return applicantResponse;},
    error:(code,message,status,requestId)=>({code,message,status,requestId}),
    // Legacy registration must not touch any of these functions.
    readJson:()=>{throw Error("Unexpected legacy form parsing");},
    verifyTurnstile:()=>{throw Error("Unexpected bypass path");}
  },{filename:"platform-registration-gate.test.cjs",timeout:2500});
  return {platformRoute,called};
}
function request(method,path){
  return new Request("https://staging.example.invalid"+path,{method});
}

test("disabled applicant handler cannot fall through into unverified public school registration",async()=>{
  const {platformRoute,called}=offlineRoute(null);
  const response=await platformRoute(request("POST","/api/public/school-registration"),
    {SCHOOL_APPLICANT_LOGIN_ENABLED:"false"},"test-request");
  assert.equal(response.status,503);
  assert.equal(response.code,"applicant_login_disabled");
  assert.equal(response.requestId,"test-request");
  assert.equal(called.applicant,1);
});

test("verified applicant handler remains authoritative once explicitly enabled",async()=>{
  const expected={status:201,body:{emailVerificationRequired:true}};
  const {platformRoute,called}=offlineRoute(expected);
  const response=await platformRoute(request("POST","/api/public/school-registration"),
    {SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true"},"test-verified");
  assert.deepEqual(response,expected);
  assert.equal(called.applicant,1);
});

test("registration fallback guard matches only the write route",async()=>{
  const {platformRoute}=offlineRoute(null);
  assert.equal(await platformRoute(request("GET","/api/public/school-registration"),{},"get"),null);
  assert.equal(await platformRoute(request("POST","/api/public/schools/NIS-000001"),{},"other"),null);
});

test("no direct unverified registration SQL remains in the platform router",()=>{
  assert.doesNotMatch(src,/insert\s+into\s+platform\.school_registrations/i);
  const afterVerifiedHandler=src.indexOf("const applicant=await handleApplicantOnboarding(",begin);
  const legacyGuard=src.indexOf('if(method==="POST"&&p==="/api/public/school-registration")',begin);
  assert.ok(afterVerifiedHandler>begin&&legacyGuard>afterVerifiedHandler&&legacyGuard<next);
  const fallback=src.slice(legacyGuard,next);
  assert.match(fallback,/return error\("applicant_login_disabled"/);
  assert.doesNotMatch(fallback,/await sql|sql\`|readJson|verifyTurnstile/);
});

test("commercial and production applicant gates remain disabled by default",()=>{
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.notEqual(cfg.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.env.staging.vars.PAYSTACK_MODE,"disabled");
});
