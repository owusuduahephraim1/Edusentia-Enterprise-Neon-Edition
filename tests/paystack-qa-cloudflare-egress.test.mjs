import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const billing=readFileSync("worker/src/subscription-billing.ts","utf8");
const a=billing.indexOf("async function paystack(");
const b=billing.indexOf("async function confirmPaidOrder(",a);
assert.ok(a>=0&&b>a,"Actual Paystack adapter must exist");
const compiled=stripTypeScriptTypes(billing.slice(a,b),{mode:"transform"});
const fail=(message,code="billing_validation_error",status=422)=>
 Object.assign(new Error(message),{code,status});
const env={PAYSTACK_SECRET_KEY:"sk_test_synthetic_not_a_real_key"};
const mk=(mock,records=[])=>vm.runInNewContext(compiled+"\npaystack",{
 fetch:mock,fail,console:{warn:s=>records.push(s)},Response,JSON
});

test("Worker Paystack API requests carry an explicit provider-recommended User-Agent",async()=>{
 let requests=0;
 const api=mk(async(url,options)=>{
   requests++;
   assert.equal(url,"https://api.paystack.co/transaction/initialize");
   assert.equal(options.redirect,"manual");
   assert.equal(options.headers.authorization,"Bearer "+env.PAYSTACK_SECRET_KEY);
   assert.ok(options.headers["user-agent"].includes("Mozilla/5.0"));
   assert.equal(options.headers["content-type"],"application/json");
   return new Response(JSON.stringify({status:true,data:{authorization_url:"https://checkout.paystack.com/test"}}),{status:200});
 });
 const output=await api(env,"/transaction/initialize",{method:"POST",body:JSON.stringify({amount:100})});
 assert.ok(output.authorization_url.startsWith("https://checkout.paystack.com/"));
 assert.equal(requests,1);
});


test("Paystack redirects never forward the secret or create a second request",async()=>{
 let requests=0;
 const logs=[];
 const api=mk(async(url,options)=>{
   requests++;
   assert.equal(url,"https://api.paystack.co/transaction/initialize");
   assert.equal(options.redirect,"manual");
   return new Response(null,{status:302,headers:{location:"https://untrusted.example/checkout"}});
 },logs);
 await assert.rejects(api(env,"/transaction/initialize",{method:"POST",body:"{}"}),
   e=>e.code==="payment_provider_redirect_refused"&&e.status===502);
 assert.equal(requests,1);
 assert.deepEqual(JSON.parse(logs[0]),{
   event:"paystack_redirect_refused",operation:"initialize",httpStatus:302
 });
 assert.doesNotMatch(logs.join(" "),/sk_test_|untrusted/);
});

test("Network failure is safely classified as a 502 and does not retry uncertain payment",async()=>{
 let requests=0;
 const logs=[];
 const api=mk(async()=>{requests++;throw new TypeError("Sensitive upstream exception text");},logs);
 await assert.rejects(api(env,"/transaction/initialize",{method:"POST",body:"{}"}),
  e=>e.code==="payment_provider_transport_failure"&&e.status===502);
 assert.equal(requests,1,"No second provider POST is permitted");
 assert.deepEqual(JSON.parse(logs[0]),{event:"paystack_transport_failure",operation:"initialize"});
 assert.doesNotMatch(logs.join(" "),/Sensitive|sk_test_/);
});

test("Provider rejection preserves 502 classification without logging merchant response",async()=>{
 const logs=[];
 const api=mk(async()=>new Response(JSON.stringify({status:false,message:"Sensitive provider detail"}),{status:403}),logs);
 await assert.rejects(api(env,"/transaction/verify/sample"),e=>e.code==="payment_provider_unavailable"&&e.status===502);
 assert.deepEqual(JSON.parse(logs[0]),{event:"paystack_api_rejected",operation:"verify",httpStatus:403});
 assert.doesNotMatch(logs.join(" "),/Sensitive|sk_test_/);
});

test("Uncertain order audit keeps restricted provider failure category only",()=>{
 assert.match(billing,/checkout_initialization_uncertain/);
 assert.match(billing,/errorCategory:/);
 assert.match(billing,/providerInitialized/);
 assert.doesNotMatch(billing,/retryProviderInitialize/);
});
