// Exercise the actual live-pilot Worker handler with synthetic local stubs.
// NEVER contacts Paystack, Neon, Cloudflare, or any real payer.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {webcrypto} from "node:crypto";

const source=readFileSync("worker/src/subscription-billing.ts","utf8");
const extract=(a,b)=>{
 const i=source.indexOf(a),j=source.indexOf(b,i);
 assert.ok(i>=0&&j>i,"Missing live Worker logic "+a);
 return stripTypeScriptTypes(source.slice(i,j).replace(/^export /,""),{mode:"transform"});
};
const code=[extract("const FEC_PILOT_SCOPE=","const fail=("),
 extract("const isReady=","function paymentCallbackUrl("),
 extract("function requireSchoolMfa(","async function paystack("),
 extract("export async function handleSchoolBilling(","function authorizationCode(")].join("\n");
const FEC_ID="58778ba5-2de6-4c03-83ac-53eff96e2f8a";
const NIS_ID="9830da5f-6b7c-4dc4-8920-1a57bc8df242";
const FIXED_KEY="00000000-0000-4000-8000-000000000028";
const NEW_KEY="22222222-2222-4222-8222-222222222222";
const env=()=>({
 PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:"sk_live_synthetic_not_a_real_key",
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",PAYSTACK_WEBHOOK_SECRET:"whsec_synthetic_not_real",
 BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_LIVE_APPROVED:"true",
 PAYSTACK_LIVE_PILOT_SCOPE:"fec-starter-term-ghs2-v1",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+50*60_000).toISOString()
});
function harness({
 tenantCode="FEC-000004",publicCode="FEC26",plan="starter",
 licence="pending_activation",paidRequired=true,dbState="isolated_ready",
 price=200,currency="GHS",prior=null,orders=0,overrides={}
}={}){
 const queries=[],providerCalls=[];
 const sql=async(strings,...args)=>{
   const q=strings.join("?").replace(/\s+/g," ").trim().toLowerCase();
   queries.push({q,args});
   if(q.startsWith("select tenant_code,public_school_code,plan_code"))
     return [{tenant_code:tenantCode,public_school_code:publicCode,plan_code:plan,
       license_status:licence,requires_paid_activation:paidRequired,database_state:dbState}];
   if(q.startsWith("select p.amount_minor,p.currency"))
     return [{amount_minor:price,currency}];
   if(q.startsWith("select * from platform.billing_orders"))return prior?[prior]:[];
   if(q.includes("count(*)::integer as n"))return [{n:q.includes("created_at>now()")?0:orders}];
   if(q.startsWith("insert into platform.billing_orders"))
     return [{id:"33333333-3333-4333-8333-333333333333"}];
   if(q.startsWith("update platform.billing_orders")||
      q.startsWith("insert into platform.billing_events"))return [];
   if(q.startsWith("select p.plan_code,lp.name as plan_name"))return [
      {plan_code:"starter",period_type:"academic_term",enabled:true,amount_minor:200,currency:"GHS"},
      {plan_code:"professional",period_type:"academic_term",enabled:true,amount_minor:200,currency:"GHS"},
      {plan_code:"enterprise",period_type:"academic_year",enabled:true,amount_minor:2000,currency:"GHS"}];
   if(q.startsWith("select plan_code,tenant_code,public_school_code"))
     return [{plan_code:plan,tenant_code:tenantCode,public_school_code:publicCode,
       status:"active",database_state:dbState,license_status:licence,requires_paid_activation:paidRequired}];
   if(q.startsWith("select code,name,description")||q.startsWith("select o.id,o.reference"))return [];
   throw Error("Unexpected synthetic SQL "+q.slice(0,110));
 };
 const json=(data,status=200)=>new Response(JSON.stringify(data),{
   status,headers:{"content-type":"application/json"}});
 const error=(code,message,status=400)=>json({error:{code,message}},status);
 const fail=(message,code="validation_error",status=422)=>Object.assign(new Error(message),{code,status});
 const sandbox=vm.createContext({
   Request,Response,URL,Headers,Date,Math,Number,Array,JSON,String,
   crypto:webcrypto,fail,json,error,
   readJson:r=>r.json(),paymentCallbackUrl:()=>"https://app.edusentia.com/payment-return.html",
   emailFor:()=>"synthetic-fec-admin@example.com",
   clean:(x,max=300)=>String(x??"").trim().slice(0,max),
   PLANS:new Set(["starter","professional","enterprise"]),
   PERIODS:new Set(["academic_term","academic_year"]),
   UUID:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
   REF:/^EDS-[0-9a-f-]{36}$/i,
   paystack:async (_env,path,options)=>{
     assert.equal(path,"/transaction/initialize");
     providerCalls.push(JSON.parse(options.body));
     return {authorization_url:"https://checkout.paystack.com/synthetic"};
   },
   fetch:()=>{throw Error("Real network is prohibited in this test");}
 });
 const billing=vm.runInContext(code+"\nhandleSchoolBilling",sandbox);
 const activeEnv={...env(),...overrides};
 const ctx={tenantId:FEC_ID,userId:"44444444-4444-4444-8444-444444444444",
    role:"system_admin",assuranceLevel:2,email:"synthetic-fec-admin@example.com"};
 const request=(url,method="POST",body={})=>new Request(url,{
   method,headers:{"origin":"https://app.edusentia.com","content-type":"application/json"},
   ...(method!=="GET"?{body:JSON.stringify(body)}:{})
 });
 const call=(selection={},identity={})=>billing(
   request("https://api.edusentia.com/api/billing/checkout","POST",
     {planCode:"starter",periodType:"academic_term",requestKey:NEW_KEY,...selection}),
   activeEnv,sql,{...ctx,...identity},"fec-synthetic");
 const catalog=(identity={})=>billing(
   request("https://api.edusentia.com/api/billing/catalog","GET"),
   activeEnv,sql,{...ctx,...identity},"fec-synthetic");
 return {call,catalog,queries,providerCalls,activeEnv};
}
test("FEC26 Starter Academic Term GH2 eligible with single stable order",async()=>{
 const h=harness(),res=await h.call(),body=await res.json();
 assert.equal(res.status,201);
 assert.equal(body.status,"pending_payment");
 assert.equal(h.providerCalls.length,1);
 assert.equal(h.providerCalls[0].amount,200);
 assert.equal(h.providerCalls[0].currency,"GHS");
 assert.equal(h.providerCalls[0].metadata.edusentia_tenant_id,FEC_ID);
 assert.equal(h.providerCalls[0].metadata.plan_code,"starter");
 assert.equal(h.providerCalls[0].metadata.license_period_type,"academic_term");
 assert.equal(h.providerCalls[0].callback_url,"https://app.edusentia.com/payment-return.html");
 const insert=h.queries.find(x=>x.q.startsWith("insert into platform.billing_orders"));
 assert.ok(insert);
 assert.ok(insert.args.includes(FIXED_KEY),"Fixed one-order key must be persistent");
});
test("Nipe and any other tenant are forbidden before SQL or provider call in FEC scope",async()=>{
 for(const tenantId of [NIS_ID,"55555555-5555-4555-8555-555555555555"]){
   const h=harness(),res=await h.call({},{tenantId});
   assert.equal(res.status,403);
   assert.equal(h.providerCalls.length,0);
   assert.equal(h.queries.length,0);
   assert.equal((await h.catalog({tenantId})).status,200);
   const cat=await (await h.catalog({tenantId})).json();
   assert.equal(cat.checkoutReady,false);
 }
});
test("pilot refuses every different plan, duration and price",async()=>{
 for(const [selection,price,expected] of [
   [{planCode:"professional"},200,403],
   [{planCode:"enterprise"},200,403],
   [{periodType:"academic_year"},200,403],
   [{},201,409]
 ]){
   const h=harness({price}),res=await h.call(selection);
   assert.equal(res.status,expected);
   assert.equal(h.providerCalls.length,0);
   assert.equal(h.queries.some(x=>x.q.startsWith("insert into platform.billing_orders")),false);
 }
});
test("wrong tenant code, public code, paid status and database readiness all fail closed",async()=>{
 const patches=[
   {tenantCode:"NIS-000001"},{publicCode:"FEC27"},
   {plan:"professional"},{licence:"active"},{licence:"expired"},
   {paidRequired:false},{dbState:"creating"}
 ];
 for(const opt of patches){
   const h=harness(opt),res=await h.call();
   assert.equal(res.status,403);
   assert.equal(h.providerCalls.length,0);
 }
});
test("MFA and role required before any database or live payment request",async()=>{
 for(const identity of [{role:"teacher"},{role:"principal"},
   {role:"system_admin",assuranceLevel:1}]){
   const h=harness();
   if(identity.role==="system_admin")
     await assert.rejects(h.call({},identity),e=>e.code==="mfa_required");
   else assert.equal((await h.call({},identity)).status,403);
   assert.equal(h.queries.length,0);
   assert.equal(h.providerCalls.length,0);
 }
});
test("closed, expired, wrong-key, unapproved and mixed release flags are refused",async()=>{
 for(const overrides of [
  {PAYSTACK_MODE:"disabled"},{BILLING_CHECKOUT_ENABLED:"false"},
  {PAYSTACK_LIVE_APPROVED:"false"},
  {PAYSTACK_LIVE_PILOT_SCOPE:"all-schools"},
  {PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()-60000).toISOString()},
  {PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+25*3600000).toISOString()},
  {PAYSTACK_SECRET_KEY:"sk_test_synthetic"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
  {PAYSTACK_WEBHOOK_SECRET:"invalid"},
  {PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1"}
 ]){
  const h=harness({overrides}),res=await h.call();
  assert.equal(res.status,503,"Expected disabled payment with "+JSON.stringify(overrides));
  assert.equal(h.queries.length,0);
  assert.equal(h.providerCalls.length,0);
 }
});
test("Nipe-only scope remains recognized but rejects FEC payment with no provider call",async()=>{
 const h=harness({overrides:{PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1"}});
 const res=await h.call();
 assert.equal(res.status,403);
 assert.equal(h.providerCalls.length,0);
 assert.equal(h.queries.some(q=>q.q.startsWith("insert into platform.billing_orders")),false);
});
test("prior order prevents a second real reference and returns fixed-key checkout idempotently",async()=>{
 const prev={id:"33333333-3333-4333-8333-333333333333",
   plan_code:"starter",period_type:"academic_term",
   status:"pending_payment",reference:"EDS-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
   checkout_url:"https://checkout.paystack.com/previous"};
 const h=harness({prior:prev});
 const first=await h.call(),second=await h.call();
 assert.equal(first.status,200);assert.equal(second.status,200);
 assert.equal((await first.json()).checkoutUrl,prev.checkout_url);
 assert.equal(h.providerCalls.length,0);
 assert.equal(h.queries.some(x=>x.q.startsWith("insert into platform.billing_orders")),false);
 const prior=harness({orders:1});
 const res=await prior.call();
 assert.equal(res.status,409);
 assert.equal((await res.json()).error.code,"live_pilot_already_attempted");
 assert.equal(prior.providerCalls.length,0);
});
test("pilot GET catalog only advertises FEC Starter Term GH2 and never all pricing",async()=>{
 const h=harness(),r=await h.catalog();assert.equal(r.status,200);
 const catalog=await r.json();
 assert.equal(catalog.checkoutReady,true);
 assert.equal(catalog.paymentMode,"live");
 const allowed=catalog.prices.filter(p=>p.enabled);
 assert.equal(allowed.length,1);
 assert.equal(allowed[0].plan_code,"starter");
 assert.equal(allowed[0].period_type,"academic_term");
 assert.equal(allowed[0].amount_minor,200);
 assert.ok(catalog.prices.every(p=>p.enabled||p.amount_minor===null));
});
test("merchant confirmation is separate; no synthetic checkout creates payment or activation",()=>{
 const body=readFileSync("worker/src/subscription-billing.ts","utf8");
 assert.match(body,/await confirmPaidOrder\(env,sql,reference\)/);
 assert.match(body,/assertPaidOrderStillSettled\(env,sql,orderId\)/);
 assert.match(body,/env\.PAYSTACK_LIVE_PILOT_SCOPE===FEC_PILOT_SCOPE/);
 assert.match(body,/FEC_PILOT_ORDER_KEY/);
 assert.doesNotMatch(readFileSync("worker/wrangler.jsonc","utf8"),/"PAYSTACK_MODE": "live"/);
});
