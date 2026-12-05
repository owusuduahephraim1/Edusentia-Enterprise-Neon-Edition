// Executable webhook request-path tests; no merchant keys or database access.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const source=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const first=source.indexOf("export async function handleBillingWebhook(");
const end=source.indexOf("export async function handleSchoolBilling(",first);
assert.ok(first>0&&end>first,"The real webhook handler must be present");
const compiled=stripTypeScriptTypes(source.slice(first,end).replace(/^export /,""),{mode:"transform"});
const reference="EDS-11111111-1111-4111-8111-111111111111";
const url="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev/api/billing/paystack/webhook";

function harness({signature=true,key="sk_test_synthetic_only"}={}){
  const calls=[];
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}});
  const error=(code,message,status=400)=>json({error:{code,message}},status);
  const ctx=vm.createContext({
    Request,Response,URL,Headers,JSON,String,Number,Array,
    json,error,
    signatureValid:async()=>signature,
    confirmPaidOrder:async(_env,_sql,ref)=>{calls.push(ref);return {id:"qa-record-only",status:"paid_awaiting_approval"};},
    clean:(value,max=300)=>String(value??"").trim().slice(0,max),
    REF:/^EDS-[0-9a-f-]{36}$/i
  });
  const handle=vm.runInContext(compiled+"\nhandleBillingWebhook",ctx);
  const request=(body,method="POST")=>new Request(url,{
    method,
    headers:{"content-type":"application/json"},
    ...(method==="POST"?{body}: {})
  });
  return {calls,handle,request,env:{
    PAYSTACK_SECRET_KEY:key,
    PAYSTACK_MODE:"test",
    PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",
    PAYSTACK_LIVE_APPROVED:"false",
    BILLING_CHECKOUT_ENABLED:"false"
  }};
}

test("A validly signed but malformed webhook is rejected before payment verification",async()=>{
  const h=harness();
  for(const malformed of ["{bad json","", "[1,2,3]","null","42","true"]){
    const response=await h.handle(h.request(malformed),h.env,null,"qa-test");
    assert.equal(response.status,400,malformed);
    const body=await response.json();
    assert.equal(body.error.code,"invalid_webhook_payload");
  }
  assert.deepEqual(h.calls,[]);
});

test("A disabled provider rejects even correctly signed incoming events, with no reconciliation",async()=>{
  const h=harness();
  const signed=JSON.stringify({event:"charge.success",
    data:{reference:"EDS-11111111-1111-4111-8111-111111111111"}});
  for(const override of [
    {PAYSTACK_MODE:"disabled"},
    {PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:"sk_test_synthetic_only"},
    {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
    {PAYSTACK_MODE:"live",PAYSTACK_SECRET_KEY:"sk_live_synthetic_only",PAYSTACK_LIVE_APPROVED:"false"}
  ]){
    const response=await h.handle(h.request(signed),{...h.env,...override},null,"qa-test");
    assert.equal(response.status,503);
    assert.deepEqual(h.calls,[]);
  }
});

test("Signature and merchant-key gates fail closed even when event bytes are malformed",async()=>{
  for(const options of [{signature:false},{key:""}]){
    const h=harness(options);
    const result=await h.handle(h.request("{malformed"),h.env,null,"qa-test");
    assert.equal(result.status,options.signature===false?403:503);
    assert.deepEqual(h.calls,[]);
  }
});

test("Signed non-payment events and unknown references cannot trigger verification",async()=>{
  const h=harness();
  const payloads=[
    {event:"invoice.update",data:{reference}},
    {event:"charge.success",data:{reference:"attacker-reference"}},
    {event:"charge.success",data:{reference:"EDS-INVALID"}},
    {event:"charge.success",data:{}}
  ];
  for(const payload of payloads){
    const response=await h.handle(h.request(JSON.stringify(payload)),h.env,null,"qa-test");
    assert.equal(response.status,200);
    assert.equal((await response.json()).ignored,true);
  }
  assert.deepEqual(h.calls,[]);
});

test("The exact signed charge-success reference is passed to server verification, never direct licence activation",async()=>{
  const h=harness();
  const response=await h.handle(h.request(JSON.stringify({
    event:"charge.success",data:{reference,amount:1,currency:"USD",status:"success"}
  })),h.env,null,"qa-test");
  assert.equal(response.status,200);
  assert.deepEqual(h.calls,[reference]);
  assert.doesNotMatch(compiled,/apply_license|complete_plan_authorization|license_status='active'/i);
  // Reference, amount and currency are ALWAYS compared with the provider response
  // by confirmPaidOrder, not trusted from the signed event body.
  assert.match(source,/verification\.reference!==reference/);
  assert.match(source,/Number\(verification\.amount\)!==Number\(o\.amount_minor\)/);
  assert.match(source,/String\(verification\.currency\)\.toUpperCase\(\)!=="GHS"/);
});

test("The webhook endpoint rejects unsupported methods, URLs and excessive payloads",async()=>{
  const h=harness();
  assert.equal((await h.handle(h.request("", "GET"),h.env,null,"qa-test")).status,405);
  assert.equal((await h.handle(h.request("x".repeat(100_001)),h.env,null,"qa-test")).status,413);
  const other=new Request(url.replace("/webhook","/not-webhook"),{method:"POST",body:"{}"});
  assert.equal(await h.handle(other,h.env,null,"qa-test"),null);
  assert.deepEqual(h.calls,[]);
});
