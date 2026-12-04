import test from "node:test";
import assert from "node:assert/strict";
import {sixDigitTotp,smokeQaAdmin} from "../scripts/paystack-qa-admin-mfa-staging-smoke.mjs";
const secret="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const account={email:"qa.admin@example.test",tenantCode:"QA_EDUSENTIA_BILLING",
  password:"QA-only-long-synthetic-test-key",totpSecret:secret};
const reply=(body,status=200,headers={})=>new Response(JSON.stringify(body),{
  status,headers:{"content-type":"application/json",...headers}
});
test("Synthetic staging MFA uses the RFC 6238 six-digit SHA-1 time counter",()=>{
  assert.equal(sixDigitTotp(secret,59000),"287082");
  assert.equal(sixDigitTotp(secret,1111111109000),"081804");
  assert.throws(()=>sixDigitTotp("not-base32"));
});
test("Never send production school credentials or authenticate without a separate TOTP seed",async()=>{
  for(const changes of [
    {email:"owner@school.com"},{tenantCode:"REAL_SCHOOL"},
    {password:"short"},{totpSecret:""},{totpSecret:"!wrong!"}
  ]){
    let calls=0;
    await assert.rejects(()=>smokeQaAdmin({...account,...changes,doFetch:()=>{
      calls++;throw Error("Unexpected outgoing network");
    }}),/QA Administrator credentials/);
    assert.equal(calls,0);
  }
});
test("Owner must enroll QA MFA first; the smoke never automatically consumes or stores a seed",async()=>{
  const paths=[];
  await assert.rejects(()=>smokeQaAdmin({...account,doFetch:async url=>{
    const path=url.pathname;paths.push(path);
    if(path==="/api/health")return reply({version:"neon-r42-teacher-staging"});
    if(path==="/api/auth/login")return reply({mfaRequired:true,mode:"enroll",
      challengeToken:"challenge",setup:{secret:"private-never-printed"}});
    throw Error("Unexpected network request");
  }}),/Owner must complete QA authenticator enrollment/);
  assert.deepEqual(paths,["/api/health","/api/auth/login"]);
});
test("Verified QA MFA admin is restricted by unpaid licence and user management before Teacher creation",async()=>{
  const paths=[],ts=59000;
  const result=await smokeQaAdmin({...account,now:()=>ts,doFetch:async(url,init)=>{
    const path=url.pathname;paths.push(path);
    assert.equal(url.hostname,"edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev");
    if(path==="/api/health")return reply({database:true,version:"neon-r42-teacher-staging"});
    if(path==="/api/auth/login"){
      const body=JSON.parse(init.body);
      assert.deepEqual(body,{email:account.email,password:account.password,
        tenantCode:account.tenantCode,turnstileToken:"XXXX.DUMMY.TOKEN.XXXX"});
      assert.equal(init.headers.origin,"https://edusentia-library-staging.pages.dev");
      return reply({mfaRequired:true,mode:"verify",challengeToken:"qa-mfa-test"});
    }
    if(path==="/api/auth/mfa/complete"){
      assert.deepEqual(JSON.parse(init.body),{challengeToken:"qa-mfa-test",code:"287082"});
      return reply({authenticated:true,membership:{tenantCode:account.tenantCode,
        role:"system_admin"},session:{assuranceLevel:2}},200,
        {"set-cookie":"__Host-edusentia_staging_session=synthetic-test-cookie; Secure; HttpOnly"});
    }
    assert.equal(init.headers.cookie,"__Host-edusentia_staging_session=synthetic-test-cookie");
    if(path==="/api/session")return reply({authenticated:true,
      membership:{tenantCode:account.tenantCode},session:{assuranceLevel:2},
      access:{mode:"restricted",reason:"awaiting_activation"}});
    if(path==="/api/license/status")return reply({license:{status:"pending_activation"}});
    if(path==="/api/compat/functions/admin-user-management"){
      assert.equal(JSON.parse(init.body).action,"list");
      if(init.headers.origin==="https://attacker.invalid")
        return reply({error:{code:"origin_denied"}},403);
      return reply({error:{code:"school_access_restricted"}},403);
    }
    if(path==="/api/bootstrap")return reply({error:{code:"school_access_restricted"}},403);
    if(path==="/api/auth/logout")return reply({ok:true});
    throw Error("Unexpected route in QA smoke");
  }});
  assert.deepEqual(result,{ok:true,role:"system_admin",mfaLevel:2,
    licence:"pending_activation",businessWriteAccess:"blocked"});
  assert.deepEqual(paths,["/api/health","/api/auth/login","/api/auth/mfa/complete",
    "/api/session","/api/license/status",
    "/api/compat/functions/admin-user-management","/api/bootstrap",
    "/api/compat/functions/admin-user-management","/api/auth/logout"]);
});
test("Staging MFA acceptance fails safely if the access gate is not deployed",async()=>{
  let loggedOut=false;
  await assert.rejects(()=>smokeQaAdmin({...account,doFetch:async(url)=>{
    if(url.pathname==="/api/health")return reply({version:"neon-r42-teacher-staging"});
    if(url.pathname==="/api/auth/login")return reply({mfaRequired:true,mode:"verify",
      challengeToken:"fake-challenge"});
    if(url.pathname==="/api/auth/mfa/complete")return reply({authenticated:true,
      membership:{role:"system_admin",tenantCode:account.tenantCode},
      session:{assuranceLevel:2}},200,
      {"set-cookie":"__Host-edusentia_staging_session=synthetic-test-cookie"});
    if(url.pathname==="/api/session")return reply({authenticated:true,
      membership:{tenantCode:account.tenantCode},session:{assuranceLevel:2},
      access:{mode:"full",reason:"approved"}});
    if(url.pathname==="/api/auth/logout"){loggedOut=true;return reply({ok:true});}
    throw Error("Unexpected route");
  }}),/Undeclared staging licence bypass/);
  assert.equal(loggedOut,true,"QA session cleanup must run even when the gate fails");
});
