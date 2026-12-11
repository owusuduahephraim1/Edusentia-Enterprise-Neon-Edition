// Full raw-body crypto tests against the actual Worker route, in memory only.
// These do NOT demonstrate a Paystack-originated delivery in production.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";
import {createHmac,webcrypto} from "node:crypto";
const source=readFileSync("worker/src/subscription-billing.ts","utf8");
const start=source.indexOf("async function verifyHmac(");
const end=source.indexOf("export async function handleSchoolBilling(",start);
assert.ok(start>=0&&end>start,"Worker cryptographic verification and billing webhook handler must exist");
const compiled=stripTypeScriptTypes(source.slice(start,end).replace(
 "export async function handleBillingWebhook(","async function handleBillingWebhook("
),{mode:"transform"});
const url="https://api.edusentia.com/api/billing/paystack/webhook";
const signSecret="whsec_synthetic_ping_secret_only_1234567890";
const liveKey="sk_live_synthetic_not_real_123456789";
const now=()=>Math.floor(Date.now()/1000);
const iso=minutes=>new Date(Date.now()+minutes*60000).toISOString();
const body=event=>JSON.stringify({event,data:{syntheticMarker:"not-an-actual-provider-ping"}});
const signing=(raw,{timestamp=now(),secret=signSecret,keyId="whk_synthetic_test_01"}={})=>{
 const digest=createHmac("sha512",secret).update(String(timestamp)+"."+raw).digest("hex");
 return "t="+timestamp+",v1="+keyId+":"+digest;
};
function harness({flags={},logs=[]}={}){
 const confirmations=[];
 const ctx=vm.createContext({
   Request,Response,URL,Headers,JSON,String,Number,Array,Boolean,
   Date,Math,RegExp,Uint8Array,TextEncoder,crypto:webcrypto,
   console:{info:m=>logs.push(m)},
   json:(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{"content-type":"application/json"}}),
   error:(code,message,status=400)=>new Response(JSON.stringify({error:{code,message}}),
     {status,headers:{"content-type":"application/json"}}),
   clean:(v,max=300)=>String(v??"").trim().slice(0,max),
   REF:/^EDS-[0-9a-f-]{36}$/i,
   confirmPaidOrder:async()=>{confirmations.push("payment_must_never_be_verified");throw Error("PAYMENT_VERIFICATION_FORBIDDEN");}
 });
 const handle=vm.runInContext(compiled+"\nhandleBillingWebhook",ctx);
 const env={
  PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"true",
  PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:iso(60),
  PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
  PAYSTACK_WEBHOOK_SECRET:signSecret,
  PAYSTACK_SECRET_KEY:liveKey,
  PAYSTACK_MODE:"disabled",PAYSTACK_LIVE_APPROVED:"false",
  BILLING_CHECKOUT_ENABLED:"false",
  ...flags
 };
 const request=(raw,signature=signing(raw),options={})=>
   new Request(options.url||url,{
     method:options.method||"POST",
     headers:{...(options.contentType===false?{}:{"Content-Type":"application/json"}),
       ...(signature?{"Paystack-Signature":signature}:{}),
       ...(options.legacy?{"X-Paystack-Signature":options.legacy}:{})
     },
     ...((options.method||"POST")==="POST"?{body:raw}:{})
   });
 return {handle,request,env,logs,confirmations};
}
test("exact valid synthetic whsec_-signed ping returns 2xx without DB or payment",async()=>{
 const h=harness(),raw=body("ping");
 const r=await h.handle(h.request(raw),h.env,()=>{throw Error("DB_WRITES_FORBIDDEN")},"synthetic-req");
 assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{ok:true,ping:true,checkoutEnabled:false,paymentProcessed:false});
 assert.equal(h.confirmations.length,0);
 assert.equal(h.logs.length,1);
 assert.match(h.logs[0],/paystack_signed_ping_verified/);
 assert.doesNotMatch(h.logs[0],/whsec_|sk_live_|syntheticMarker/);
});
test("unsigned, tampered, wrong whsec_, stale signed timestamp fail closed",async()=>{
 const h=harness(),raw=body("ping");
 for(const [caseName,message,signature] of [
   ["missing-signature",raw,null],
   ["tampered-body",raw+" ",signing(raw)],
   ["wrong-signing-secret",raw,signing(raw,{secret:"whsec_wrong_synthetic"})],
   ["expired-timestamp",raw,signing(raw,{timestamp:now()-301})],
   // Leave a margin beyond the 300s limit for a one-second clock boundary.
   ["future-timestamp",raw,signing(raw,{timestamp:now()+305})],
   ["invalid-key-id",raw,signing(raw,{keyId:"wrong_provider_id"})],
 ]){
   const r=await h.handle(h.request(message,signature),h.env,null,"synthetic-req");
   assert.equal(r.status,403,caseName);
 }
 assert.deepEqual(h.confirmations,[]);
 assert.deepEqual(h.logs,[]);
});
test("legacy signature cannot downgrade a modern-only diagnostic",async()=>{
 const h=harness(),raw=body("ping");
 const legacy=createHmac("sha512",liveKey).update(raw).digest("hex");
 const r=await h.handle(h.request(raw,null,{legacy}),h.env,null,"synthetic-req");
 assert.equal(r.status,403);
 assert.equal(h.logs.length,0);
});
test("real charge.success even with valid whsec_ is NOT acknowledged or reconciled",async()=>{
 const h=harness();
 for(const event of ["charge.success","transfer.success","invoice.create","subscription.create"]){
   const raw=body(event);
   const r=await h.handle(h.request(raw),h.env,null,"synthetic-req");
   assert.equal(r.status,503,event);
 }
 assert.equal(h.confirmations.length,0);
 assert.equal(h.logs.length,0);
});
test("diagnostic cannot activate with checkout, billing, or live-payment approval enabled",async()=>{
 const blocked=[
  {BILLING_CHECKOUT_ENABLED:"true"},
  {PAYSTACK_MODE:"live"},
  {PAYSTACK_MODE:"test"},
  {PAYSTACK_LIVE_APPROVED:"true"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
  {PAYSTACK_WEBHOOK_SECRET:""},
  {PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false"}
 ];
 for(const flags of blocked){
  const h=harness({flags}),raw=body("ping");
  const r=await h.handle(h.request(raw),h.env,null,"synthetic-req");
  assert.equal(r.status,503,JSON.stringify(flags));
  assert.equal(h.logs.length,0);
 }
});
test("missing, expired, and beyond-6h diagnostic windows refuse every ping",async()=>{
 for(const expiry of ["",iso(-1),iso(361),"invalid-iso"]){
  const h=harness({flags:{PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:expiry}});
  const raw=body("ping");
  const r=await h.handle(h.request(raw),h.env,null,"synthetic-req");
  assert.equal(r.status,503,expiry);
  assert.equal(h.logs.length,0);
 }
});
test("diagnostic refuses non-JSON, oversized, malformed, and non-object events",async()=>{
 const h=harness();
 const large=JSON.stringify({event:"ping",oversized:"x".repeat(2500)});
 assert.equal((await h.handle(h.request(large),h.env,null,"synthetic")).status,413);
 const raw=body("ping");
 assert.equal((await h.handle(h.request(raw,signing(raw),{contentType:false}),h.env,null,"synthetic")).status,415);
 for(const malformed of ["{bad",JSON.stringify([1,2]),"null",'"ping"']){
  const r=await h.handle(h.request(malformed),h.env,null,"synthetic");
  assert.equal(r.status,malformed==="{bad"?400:503);
 }
 assert.equal(h.logs.length,0);
 assert.equal(h.confirmations.length,0);
});
test("no probe on GET or a different URL",async()=>{
 const h=harness(),raw=body("ping");
 assert.equal((await h.handle(h.request(raw,null,{method:"GET"}),h.env,null,"synthetic")).status,405);
 assert.equal(await h.handle(h.request(raw,signing(raw),{url:url+"/malicious"}),h.env,null,"synthetic"),null);
 assert.equal(h.logs.length,0);
});
test("worker main config never enables billing or diagnostic by default",()=>{
 const config=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
 assert.equal(config.vars.PAYSTACK_MODE,"disabled");
 assert.equal(config.vars.PAYSTACK_LIVE_APPROVED,"false");
 assert.equal(config.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(config.vars.PAYSTACK_WEBHOOK_SIGNING_MODE,"disabled");
 assert.equal(config.vars.PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED,"false");
 assert.equal(config.vars.PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT,"");
});
