import test from "node:test";
import assert from "node:assert/strict";
import {
 assertTestReconciliationScope,assertUncertainQaOrders,
 classifyPaystackTestVerify,auditTestLedgerReadOnly
} from "../scripts/launch-paystack-test-ledger-readonly-audit.mjs";

const refs=Array.from({length:4},(_,i)=>"EDS-1111111"+(i+1)+"-2222-4333-8444-555555555555");
const orders=()=>refs.map(reference=>({
 reference,status:"initiating",amount_minor:100,currency:"GHS",
 provider_transaction_id:null,checkout_url:null,verified_at:null
}));
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 EDUSENTIA_LAUNCH_QA_ACTION:"AUDIT_BOTH_READ_ONLY",
 PAYSTACK_QA_TEST_SECRET_KEY:"sk_test_synthetic_only_12345678",
 TEACHER_STAGING_ADMIN_NEON_URL:"postgresql://edusentia_qa_auditor:synthetic@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require"
};
function db(){
 const calls=[];
 return {calls,query:async(query,params)=>{
  calls.push({query,params});
  if(query.includes("current_database()"))
   return [{db:"edusentia",role:"edusentia_qa_auditor",tenants:1,qa_tenants:1}];
  if(query.includes("order by created_at"))return orders();
  if(query.includes("count(*)::int as uncertain"))return [{uncertain:4}];
  throw Error("Unexpected synthetic query");
 }};
}
test("reject live keys, wrong DB hosts and arbitrary dispatches before any external call",()=>{
 assert.doesNotThrow(()=>assertTestReconciliationScope(env));
 for(const bad of [
  {PAYSTACK_QA_TEST_SECRET_KEY:"sk_live_synthetic_only_12345678"},
  {TEACHER_STAGING_ADMIN_NEON_URL:"postgresql://edusentia_qa_auditor:pass@ep-prod.other.example.com/edusentia?sslmode=require"},
  {GITHUB_REF:"refs/heads/feature"},
  {EDUSENTIA_LAUNCH_QA_ACTION:"SEND_PAYMENT"}
 ])assert.throws(()=>assertTestReconciliationScope({...env,...bad}));
});
test("only four exact non-activated synthetic TEST orders are accepted",()=>{
 assert.equal(assertUncertainQaOrders(orders()),true);
 assert.equal(assertUncertainQaOrders(orders().map(x=>({...x,provider_transaction_id:""}))),true);
 for(const bad of [
  orders().slice(0,3),
  orders().map((x,i)=>i===0?{...x,status:"active"}:x),
  orders().map((x,i)=>i===0?{...x,amount_minor:200}:x),
  orders().map((x,i)=>i===0?{...x,provider_transaction_id:"id"}:x),
  orders().map((x,i)=>i===0?{...x,reference:refs[1]}:x)
 ])assert.throws(()=>assertUncertainQaOrders(bad));
});
test("Paystack TEST verifies exact reference, domain and GHS 1 test amount only",()=>{
 const ref=refs[0],response={status:200,ok:true};
 const payload={status:true,data:{reference:ref,domain:"test",currency:"GHS",amount:100,status:"success"}};
 assert.equal(classifyPaystackTestVerify(response,payload,ref),"success");
 for(const message of [undefined,"Invalid request","Invalid authorization"]){
  assert.throws(()=>classifyPaystackTestVerify({status:400,ok:false},{status:false,message},ref),/QA_PROVIDER_VERIFY_READ_FAILED/);
 }
 assert.equal(classifyPaystackTestVerify({status:404,ok:false},{status:false,message:"Transaction reference not found"},ref),"not_found");
 for(const bad of [
  {reference:"wrong"}, {domain:"live"}, {amount:200},{currency:"NGN"}
 ])assert.throws(()=>classifyPaystackTestVerify(response,{
   status:true,data:{...payload.data,...bad}},ref));
});
test("four provider GET requests return counts only and never change financial state",async()=>{
 const d=db(),req=[];
 const result=await auditTestLedgerReadOnly({env,db:d,fetcher:async(url,options)=>{
  req.push({url,options});
  assert.equal(options.method,"GET");
  return {status:400,ok:false,json:async()=>({status:false,message:"Transaction not found"})};
 }});
 assert.equal(result.inspected,4);
 assert.equal(result.providerStatuses.not_found,4);
 assert.equal(result.providerSuccessNeedsManualSignedWebhookAndMfaReview,false);
 assert.equal(result.newChargesCreated,0);
 assert.equal(result.databaseChangesPerformed,false);
 assert.equal(d.calls.length,3);
 assert.ok(d.calls.every(c=>/^\s*select /i.test(c.query)));
 assert.doesNotMatch(JSON.stringify(result),/EDS-|synthetic|sk_test_/);
 assert.equal(req.length,4);
 assert.ok(req.every(r=>r.url.startsWith("https://api.paystack.co/transaction/verify/")));
});
test("matching provider success demands manual webhook review, never automatically activates licence",async()=>{
 const d=db();
 const result=await auditTestLedgerReadOnly({env,db:d,fetcher:async(url)=>{
  const reference=decodeURIComponent(url.split("/").at(-1));
  return {status:200,ok:true,json:async()=>({status:true,
    data:{reference,amount:100,domain:"test",currency:"GHS",status:"success"}})};
 }});
 assert.equal(result.providerStatuses.success,4);
 assert.equal(result.providerSuccessNeedsManualSignedWebhookAndMfaReview,true);
 assert.equal(result.fullCommercialReleaseApproved,false);
});
