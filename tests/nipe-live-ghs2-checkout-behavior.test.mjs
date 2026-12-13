// Execute the real school checkout handler against synthetic school data only.
// No provider requests, Neon writes, credentials or money movements occur.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {webcrypto,createHash} from "node:crypto";
import {scheduleFingerprint} from "../scripts/public-ghs-price-schedule.mjs";
const source=readFileSync("worker/src/subscription-billing.ts","utf8");
const extract=(a,b)=>{const i=source.indexOf(a),j=source.indexOf(b,i);
 assert.ok(i>=0&&j>i,"Missing actual Worker logic: "+a);
 return stripTypeScriptTypes(source.slice(i,j).replace(/^export /,""),{mode:"transform"});};
const code=[extract("const FEC_PILOT_SCOPE=","const fail=("),
 extract("const isReady=","function paymentCallbackUrl("),
 extract("const COMMERCIAL_PRICE_KEYS=","// END_PUBLIC_COMMERCIAL_PRICE_GATE"),
 extract("function requireSchoolMfa(","async function paystack("),
 extract("export async function handleSchoolBilling(","function authorizationCode(")].join("\n");
const tenant="9830da5f-6b7c-4dc4-8920-1a57bc8df242";
const requestKey="22222222-2222-4222-8222-222222222222";
const fixedKey="00000000-0000-4000-8000-000000000026";
// Synthetic-only commercial tariff fixtures, never production price approvals.
const demoSchedule=[
 ["starter","academic_term",12000],["starter","academic_year",45000],
 ["professional","academic_term",23000],["professional","academic_year",85000],
 ["enterprise","academic_term",41000],["enterprise","academic_year",155000]
];
const demoPrices=demoSchedule.map(([plan_code,period_type,amount_minor])=>({
 plan_code,period_type,amount_minor,currency:"GHS",enabled:true
}));
const goodEnv=()=>({
 PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:["sk","live","synthetic"].join("_"),
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
 PAYSTACK_WEBHOOK_SECRET:["whsec","synthetic"].join("_"),
 BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_LIVE_APPROVED:"true",
 PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+2*3600000).toISOString()
});
function harness({school="NIS-000001",price=200,prior=null,n=0,overrides={},commercialRows=demoPrices}={}){
 const queries=[],providerCalls=[];
 const sql=async(strings,...args)=>{
  const q=strings.join("?").replace(/\s+/g," ").trim().toLowerCase();
  queries.push({q,args});
  if(q.startsWith("select tenant_code from platform.tenant_control"))return [{tenant_code:school}];
  if(q.startsWith("select revision,approved_digest from platform.billing_price_schedule_state"))
    return [{revision:0,approved_digest:null}];
  if(q.startsWith("select p.plan_code,p.period_type,p.amount_minor"))return commercialRows;
  if(q.startsWith("select status,database_state from platform.tenant_control"))
    return [{status:"active",database_state:"isolated_ready"}];
  if(q.startsWith("select p.amount_minor,p.currency"))return [{amount_minor:price,currency:"GHS"}];
  if(q.startsWith("select * from platform.billing_orders"))return prior?[prior]:[];
  if(q.includes("count(*)::integer as n"))return [{n:q.includes("created_at>now()")?0:n}];
  if(q.startsWith("insert into platform.billing_orders"))return [{id:"33333333-3333-4333-8333-333333333333"}];
  if(q.startsWith("update platform.billing_orders")||q.startsWith("insert into platform.billing_events"))return [];
  throw Error("Unexpected synthetic query "+q.slice(0,60));
 };
 const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});
 const error=(code,message,status=400)=>json({error:{code,message}},status);
 const fail=(message,code="billing_validation_error",status=422)=>Object.assign(new Error(message),{code,status});
 const sandbox=vm.createContext({
  Request,Response,URL,Headers,Date,Math,Number,Array,JSON,String,Map,
  crypto:webcrypto,fail,json,error,
  sha256Hex:async value=>createHash("sha256").update(value).digest("hex"),
  readJson:async r=>r.json(),
  paymentCallbackUrl:()=>"https://app.edusentia.com/payment-return.html",
  emailFor:()=>"admin@nipe.edu.gh",
  clean:(x,max=300)=>String(x??"").trim().slice(0,max),
  PLANS:new Set(["starter","professional","enterprise"]),
  PERIODS:new Set(["academic_term","academic_year"]),
  UUID:/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  REF:/^EDS-[0-9a-f-]{36}$/i,
  paystack:async (_env,path,options)=>{
   assert.equal(path,"/transaction/initialize");
   const request=JSON.parse(options.body);providerCalls.push(request);
   return {authorization_url:"https://checkout.paystack.com/synthetic"};
  },
  fetch:()=>{throw Error("No live HTTP permitted");}
 });
 const real=vm.runInContext(code+"\nhandleSchoolBilling",sandbox);
 const env={...goodEnv(),...overrides};
 const ctx={tenantId:tenant,userId:"44444444-4444-4444-8444-444444444444",
  role:"system_admin",assuranceLevel:2,email:"admin@nipe.edu.gh"};
 const call=(selection={},identity={})=>real(
   new Request("https://api.edusentia.com/api/billing/checkout",{
     method:"POST",headers:{Origin:"https://app.edusentia.com","content-type":"application/json"},
     body:JSON.stringify({planCode:"enterprise",periodType:"academic_term",requestKey,...selection})
   }),env,sql,{...ctx,...identity},"synthetic-only");
 return {call,providerCalls,queries};
}
test("Other schools and unapproved plan/period never create Live checkout",async()=>{
 for(const [options,selection,expected] of [
  [{school:"OTHER-000002"},{},403],
  [{},{planCode:"professional"},403],
  [{},{periodType:"academic_year"},403],
  [{price:201},{},409]
 ]){
  const h=harness(options),r=await h.call(selection);
  assert.equal(r.status,expected);
  assert.equal(h.providerCalls.length,0);
  assert.ok(!h.queries.some(x=>x.q.startsWith("insert")));
 }
});
test("Unapproved, expired, wrong-signature or disabled mode refuses before any SQL",async()=>{
 for(const overrides of [
  {PAYSTACK_MODE:"disabled"},{BILLING_CHECKOUT_ENABLED:"false"},
  {PAYSTACK_LIVE_APPROVED:"false"},{PAYSTACK_LIVE_PILOT_SCOPE:"all-schools"},
  {PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()-60000).toISOString()},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
  {PAYSTACK_WEBHOOK_SECRET:"invalid"}
 ]){
  const h=harness({overrides}),r=await h.call();
  assert.equal(r.status,503);
  assert.equal(h.providerCalls.length,0);
  assert.equal(h.queries.length,0);
 }
});
test("MFA required and only system_admin can start a charge",async()=>{
 for(const identity of [
  {role:"teacher"},{role:"principal"},{role:"system_admin",assuranceLevel:1}
 ]){
  const h=harness();
  if(identity.role==="system_admin")
   await assert.rejects(h.call({},identity),e=>e.code==="mfa_required");
  else assert.equal((await h.call({},identity)).status,403);
  assert.equal(h.queries.length,0);
  assert.equal(h.providerCalls.length,0);
 }
});
test("Existing pilot always reuses same checkout without reinitializing",async()=>{
 const prev={id:"33333333-3333-4333-8333-333333333333",
  plan_code:"enterprise",period_type:"academic_term",status:"pending_payment",
  checkout_url:"https://checkout.paystack.com/previous",reference:"EDS-synthetic"};
 const h=harness({prior:prev}),r=await h.call();
 assert.equal(r.status,200);
 assert.equal((await r.json()).checkoutUrl,prev.checkout_url);
 assert.equal(h.providerCalls.length,0);
 assert.ok(!h.queries.some(x=>x.q.startsWith("insert")));
});
test("Any prior order blocks a second Live pilot reference",async()=>{
 const h=harness({n:1}),r=await h.call();
 assert.equal(r.status,409);
 assert.equal((await r.json()).error.code,"live_pilot_already_attempted");
 assert.equal(h.providerCalls.length,0);
});
test("Exactly one synthetic new order uses fixed UUID and 200 pesewas",async()=>{
 const h=harness(),r=await h.call();
 assert.equal(r.status,201);
 assert.equal((await r.json()).status,"pending_payment");
 assert.equal(h.providerCalls.length,1);
 const p=h.providerCalls[0];
 assert.equal(p.amount,200);assert.equal(p.currency,"GHS");
 assert.equal(p.email,"admin@nipe.edu.gh");
 assert.equal(p.metadata.edusentia_tenant_id,tenant);
 assert.equal(p.metadata.plan_code,"enterprise");
 assert.equal(p.metadata.license_period_type,"academic_term");
 assert.equal(p.callback_url,"https://app.edusentia.com/payment-return.html");
 const ins=h.queries.find(x=>x.q.startsWith("insert into platform.billing_orders"));
 assert.ok(ins);
 assert.ok(ins.args.includes(fixedKey),"Unique tenant request ID must be fixed for one Live payment");
});

const publicRelease={PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
 PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
 PAYSTACK_COMMERCIAL_PRICE_SHA256:scheduleFingerprint(demoSchedule)};
test("Commercial release uses exact owner-approved server quotes and rejects price drift",async()=>{
 for(const [planCode,periodType,price] of demoSchedule){
  const h=harness({school:"OTHER",price,overrides:publicRelease});
  assert.equal((await h.call({planCode,periodType,amount:1})).status,201);
  assert.equal(h.providerCalls[0].amount,price);
  const altered=demoPrices.map(r=>r.plan_code===planCode&&r.period_type===periodType?
   {...r,amount_minor:r.amount_minor+1}:r);
  const drift=harness({school:"OTHER",price:price+1,
    overrides:publicRelease,commercialRows:altered});
  assert.equal((await drift.call({planCode,periodType})).status,409);
  assert.equal(drift.providerCalls.length,0);
 }
});
test("Public release needs pilot acceptance and rejects mixed or unapproved settings",async()=>{
 for(const change of [{PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"false"},{PAYSTACK_LIVE_APPROVED:"false"},
  {PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1"},{PAYSTACK_COMMERCIAL_TENANT:tenant},
  {PAYSTACK_SECRET_KEY:"sk_test_synthetic"},{PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"}]){
  const h=harness({overrides:{...publicRelease,...change}});
  assert.equal((await h.call()).status,503);
  assert.equal(h.providerCalls.length,0);
 }
});
test("Commercial pilot is single-tenant, time-limited and uses one stable order key",async()=>{
 const pilot={PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_COMMERCIAL_RELEASE:"single-school-ghs-v1",PAYSTACK_COMMERCIAL_TENANT:tenant};
 const h=harness({school:"OTHER",overrides:pilot});
 assert.equal((await h.call()).status,201);
 assert.ok(h.queries.find(x=>x.q.startsWith("insert into platform.billing_orders")).args.includes("00000000-0000-4000-8000-000000000027"));
 assert.equal((await h.call({},{tenantId:requestKey})).status,403);
 assert.equal(h.providerCalls.length,1);
 assert.equal((await harness({overrides:{...pilot,PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(0).toISOString()}}).call()).status,503);
});
