import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const code=fs.readFileSync("worker/src/subscription-billing.ts","utf8");
const a=code.indexOf("function emailFor(");
const b=code.indexOf("function requireSchoolMfa(",a);
assert.ok(a>=0&&b>a,"Actual billing contact selector must exist");
const compiled=stripTypeScriptTypes(code.slice(a,b),{mode:"transform"});
const clean=(v,max=300)=>String(v??"").trim().slice(0,max);
const fail=(message,code="billing_validation_error",status=422)=>
 Object.assign(new Error(message),{code,status});
const emailFor=vm.runInNewContext(compiled+"\nemailFor",{clean,fail});
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const tenantId="10000000-0000-4000-8000-000000000001";
const appOrigin="https://edusentia-library-staging.pages.dev";
const qa={tenantId,email:"qa.admin@example.test"};
const staging={PAYSTACK_MODE:"test",APP_ORIGIN:appOrigin,
 PAYSTACK_QA_TEST_CONTACT_EMAIL:"edusentia-test+qa-admin@example.com"};

test("Synthetic School Administrator keeps login email but Paystack uses accepted test-only contact",()=>{
 const before=qa.email;
 assert.equal(emailFor(qa,staging),"edusentia-test+qa-admin@example.com");
 assert.equal(qa.email,before);
 assert.equal(cfg.env.staging.vars.PAYSTACK_QA_TEST_CONTACT_EMAIL,"edusentia-test+qa-admin@example.com");
 assert.equal(Object.hasOwn(cfg.vars,"PAYSTACK_QA_TEST_CONTACT_EMAIL"),false);
});

test("Missing or unexpected staging QA billing alias is rejected before checkout",()=>{
 for(const contact of ["","qa.admin@example.test","edusentia-test+qa-admin@example.test",
  "someone@gmail.com","edusentia-test+qa-admin@example.com.evil",
  "edusentia-test+qa-admin@another.com"]){
  assert.throws(()=>emailFor(qa,{...staging,PAYSTACK_QA_TEST_CONTACT_EMAIL:contact}),
   error=>error.code==="billing_not_configured"&&error.status===503);
 }
});

test("QA-only exception cannot run on a live key, other tenant, other user or different origin",()=>{
 const live={...staging,PAYSTACK_MODE:"live"};
 assert.throws(()=>emailFor(qa,live),e=>e.code==="invalid_checkout_email");
 const other={tenantId:"20000000-0000-4000-8000-000000000001",email:qa.email};
 assert.throws(()=>emailFor(other,staging),e=>e.code==="invalid_checkout_email");
 assert.throws(()=>emailFor(qa,{...staging,APP_ORIGIN:"https://edusentia.com"}),e=>e.code==="invalid_checkout_email");
 const otherAccount={tenantId,email:"another@example.test"};
 assert.throws(()=>emailFor(otherAccount,staging),e=>e.code==="invalid_checkout_email");
});

test("Normal legitimate school billing email is not rewritten in test or live",()=>{
 for(const env of [staging,{...staging,PAYSTACK_MODE:"live",APP_ORIGIN:"https://edusentia.com"}]){
  assert.equal(emailFor({tenantId,email:"office@school.edu.gh"},env),"office@school.edu.gh");
 }
 assert.throws(()=>emailFor({tenantId,email:"user@unknown.invalid"},staging),
  e=>e.code==="invalid_checkout_email");
});

test("Only real staging checkout uses protected contact selector and preserves legacy callback path",()=>{
  assert.match(code,/const amount=Number\(\(quoted\[0\] as any\)\.amount_minor\)/);
  assert.match(code,/const contact=emailFor\(ctx,env\);/);
  assert.match(code,/if\(pilot&&\(amount!==200\|\|currency!=="GHS"\)\)/);
 assert.match(code,/email:contact,amount,currency:"GHS",reference,callback_url:paymentCallbackUrl\(env,request\)/);
 assert.match(code,/providerInitialized=true;/);
 const workflow=fs.readFileSync(".github/workflows/paystack-qa-sandbox-e2e-stage.yml","utf8");
 assert.match(workflow,/stage\.PAYSTACK_QA_TEST_CONTACT_EMAIL!=="edusentia-test\+qa-admin@example\.com"/);
 assert.match(workflow,/PAYSTACK_MODE="test"/);
 assert.match(workflow,/PAYSTACK_LIVE_APPROVED="false"/);
});
