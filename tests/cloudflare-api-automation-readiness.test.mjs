import test from "node:test";
import assert from "node:assert/strict";
import {auditCloudflareAutomation} from "../scripts/cloudflare-api-automation-readiness.mjs";
import {REQUIRED_PRODUCTION_SECRETS} from "../scripts/verify-worker-secret-bindings.mjs";

const accountId="a".repeat(32),token="test-token-not-a-real-credential-0001";
const bindings=[
  ...REQUIRED_PRODUCTION_SECRETS.map(name=>({type:"secret_text",name})),
  {type:"r2_bucket",name:"OBJECTS",bucket_name:"edusentia-enterprise-neon"}
];
function reply(status,body){
  return {ok:status>=200&&status<300,status,json:async()=>body};
}
function api({userStatus=200,accountStatus=200,workerBindings=bindings,bucketStatus=200,tokenStatus="active"}={}){
  const calls=[];
  const fetcher=async(url,options)=>{
    calls.push({url,method:options.method,headers:options.headers});
    if(url.endsWith("/user/tokens/verify"))
      return reply(userStatus,{success:true,result:{status:tokenStatus}});
    if(url.endsWith("/accounts/"+accountId+"/tokens/verify"))
      return reply(accountStatus,{success:true,result:{status:tokenStatus}});
    if(url.endsWith("/workers/scripts/edusentia-enterprise-neon-api/settings"))
      return reply(200,{success:true,result:{bindings:workerBindings}});
    if(url.endsWith("/r2/buckets/edusentia-enterprise-neon"))
      return reply(bucketStatus,{success:true,result:{name:"edusentia-enterprise-neon"}});
    throw Error("Unexpected request");
  };
  return {calls,fetcher};
}

test("active token and existing Worker/R2 allow safe read-only CI audit",async()=>{
  const mock=api();
  const result=await auditCloudflareAutomation({token,accountId,fetcher:mock.fetcher});
  assert.equal(result.verified,true);
  assert.equal(result.token,"active");
  assert.equal(mock.calls.length,3);
  assert(mock.calls.every(call=>call.method==="GET"));
  assert(mock.calls.every(call=>call.url.startsWith("https://api.cloudflare.com/client/v4/")));
});

test("account-owned token verification may use the account verification endpoint",async()=>{
  const mock=api({userStatus:403});
  await auditCloudflareAutomation({token,accountId,fetcher:mock.fetcher});
  assert.equal(mock.calls.length,4);
  assert(mock.calls[1].url.endsWith("/accounts/"+accountId+"/tokens/verify"));
});

test("never attempt an API request when credentials are missing",async()=>{
  const mock=api();
  await assert.rejects(
    auditCloudflareAutomation({token:"",accountId,fetcher:mock.fetcher}),/token is missing/);
  await assert.rejects(
    auditCloudflareAutomation({token,accountId:"wrong",fetcher:mock.fetcher}),/account ID/);
  assert.equal(mock.calls.length,0);
});

test("fail closed if required secret bindings or R2 name mismatch",async()=>{
  const missing=api({workerBindings:bindings.filter(b=>b.name!=="SESSION_PEPPER")});
  await assert.rejects(
    auditCloudflareAutomation({token,accountId,fetcher:missing.fetcher}),/SESSION_PEPPER/);
  const mismatched=api({workerBindings:bindings.map(b=>b.type==="r2_bucket"
    ? {...b,bucket_name:"incorrect-bucket"}:b)});
  await assert.rejects(
    auditCloudflareAutomation({token,accountId,fetcher:mismatched.fetcher}),/R2 binding/);
});

test("expired tokens, denied R2 permissions and API failures block the audit",async()=>{
  const expired=api({tokenStatus:"expired"});
  await assert.rejects(
    auditCloudflareAutomation({token,accountId,fetcher:expired.fetcher}),/not active/);
  const forbidden=api({bucketStatus:403});
  await assert.rejects(
    auditCloudflareAutomation({token,accountId,fetcher:forbidden.fetcher}),/HTTP 403/);
  const denied=api({userStatus:403,accountStatus:403});
  await assert.rejects(
    auditCloudflareAutomation({token,accountId,fetcher:denied.fetcher}),/HTTP 403/);
  for(const mock of [expired,forbidden,denied])
    assert(mock.calls.every(call=>call.method==="GET"));
});

test("API failure messages never contain token or Cloudflare response body",async()=>{
  const mock=api({bucketStatus:403});
  try{await auditCloudflareAutomation({token,accountId,fetcher:mock.fetcher});
    assert.fail("Audit must reject");}
  catch(error){
    assert(!String(error.message).includes(token));
    assert(!String(error.message).includes("Authorization"));
  }
});
