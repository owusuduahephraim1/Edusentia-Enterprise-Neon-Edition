import test from "node:test";
import assert from "node:assert/strict";
import {waitForResetCapability,postPromotionChecks}
 from "../scripts/school-admin-reset-live-release.mjs";

function response(status,body={}){
 return {status,json:async()=>body};
}
const target="https://api.edusentia.com";
test("Cloudflare's former Worker 404 and flag-off edges are polled until reset is serving",async()=>{
 const calls=[],q=[response(404),response(200,{ok:true,passwordResetEmailEnabled:false}),
  response(200,{ok:true,passwordResetEmailEnabled:true})];
 const result=await waitForResetCapability(async(url,init)=>{
   assert.equal(url,target+"/api/public/password-reset-capability");
   assert.equal(init.method,"GET");assert.equal(init.headers["Cache-Control"],"no-cache");
   calls.push(url);return q.shift();
 },{attempts:3,sleep:async()=>{}});
 assert.equal(result.ok,true);assert.equal(result.attempt,3);assert.equal(calls.length,3);
});
test("Transient network propagation also recovers without changing traffic",async()=>{
 let n=0;
 const result=await waitForResetCapability(async()=>{n++;
  if(n===1)throw Error("test-only-network-drop");
  return response(200,{ok:true,passwordResetEmailEnabled:true});
 },{attempts:2,sleep:async()=>{}});
 assert.equal(result.attempt,2);
});
test("A permanently disabled feature fails closed with redacted actionable reason",async()=>{
 await assert.rejects(waitForResetCapability(
  async()=>response(200,{ok:true,passwordResetEmailEnabled:false}),
  {attempts:2,sleep:async()=>{}}),
 /SCHOOL_ADMIN_RESET_RELEASE_CAPABILITY_NOT_READY_CAPABILITY_STILL_DISABLED/);
});
test("Webhook GET remains rejected and platform email audits require authentication",async()=>{
 const calls=[];
 const f=async(url)=>{
  calls.push(url);
  if(url.endsWith("/password-reset-capability"))
   return response(200,{ok:true,passwordResetEmailEnabled:true});
  if(url.endsWith("/paystack/webhook"))return response(405);
  if(url.endsWith("/platform/notifications/email"))return response(401);
  throw Error("unexpected endpoint");
 };
 const result=await postPromotionChecks(f,{attempts:1,sleep:async()=>{}});
 assert.equal(result.webhookMethodSafe,true);
 assert.equal(result.ownerAuditProtected,true);
 assert.equal(calls.length,3);
});
test("Never accept public billing webhook GET or exposed administration email records",async()=>{
 for(const [webhookCode,emailCode] of [[200,401],[405,200]]){
  await assert.rejects(postPromotionChecks(async(url)=>{
   if(url.endsWith("/password-reset-capability"))
    return response(200,{ok:true,passwordResetEmailEnabled:true});
   if(url.endsWith("/paystack/webhook"))return response(webhookCode);
   return response(emailCode);
  },{attempts:1,sleep:async()=>{}}),
  /SCHOOL_ADMIN_RESET_RELEASE_(PAYSTACK_WEBHOOK_METHOD_DRIFT|PROTECTED_EMAIL_LOG_PUBLIC)/);
 }
});
