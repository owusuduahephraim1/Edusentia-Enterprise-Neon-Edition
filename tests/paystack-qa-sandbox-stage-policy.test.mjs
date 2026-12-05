import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createHmac} from "node:crypto";
import {probeQaStagingWebhook} from "../scripts/paystack-qa-staging-webhook-smoke.mjs";

const workflow=fs.readFileSync(".github/workflows/paystack-qa-sandbox-e2e-stage.yml","utf8");
const wrangler=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const key="sk_test_synthetic_qa_test_not_a_merchant_key";
const origin="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";

test("Paystack QA TEST checkout staging requires owner opt-in and exact synthetic tenant",()=>{
 assert.match(workflow,/vars\.PAYSTACK_QA_SANDBOX_PR_ENABLED == 'true'/);
 assert.match(workflow,/environment: teacher-library-staging/);
 assert.match(workflow,/github\.head_ref == 'feat\/school-subscription-paystack-checkout'/);
 assert.match(workflow,/PAYSTACK_QA_TEST_SECRET_KEY: \$\{\{ secrets\.PAYSTACK_QA_TEST_SECRET_KEY \}\}/);
 assert.match(workflow,/TEACHER_STAGING_WORKER_NEON_URL: \$\{\{ secrets\.TEACHER_STAGING_WORKER_NEON_URL \}\}/);
 assert.match(workflow,/TEACHER_STAGING_ADMIN_NEON_URL: \$\{\{ secrets\.TEACHER_STAGING_ADMIN_NEON_URL \}\}/);
 assert.match(workflow,/edusentia_qa_000001/);
 assert.match(workflow,/QA_EDUSENTIA_BILLING/);
 assert.match(workflow,/current_user='edusentia_qa_auditor'/);
 assert.match(workflow,/select count\(\*\) from platform\.billing_orders/);
 assert.match(workflow,/PAYSTACK_QA_PROVIDER_PR_ENABLED/);
 assert.doesNotMatch(workflow,/workflow_dispatch:|vars\.PAYSTACK_QA_SANDBOX_PR_ENABLED == 'false'/);
});

test("Paystack QA TEST deployment changes only staging Worker and never tracked production config",()=>{
 assert.equal(wrangler.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(wrangler.vars.PAYSTACK_MODE,"disabled");
 assert.equal(wrangler.vars.PAYSTACK_WEBHOOK_SIGNING_MODE,"disabled");
 assert.equal(wrangler.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(wrangler.env.staging.vars.PAYSTACK_MODE,"disabled");
 assert.equal(wrangler.env.staging.vars.PAYSTACK_WEBHOOK_SIGNING_MODE,"legacy");
 assert.match(workflow,/config\.env\.staging\.vars\.PAYSTACK_MODE="test"/);
 assert.match(workflow,/config\.env\.staging\.vars\.BILLING_CHECKOUT_ENABLED="true"/);
 assert.match(workflow,/config\.env\.staging\.vars\.PAYSTACK_WEBHOOK_SIGNING_MODE="legacy"/);
 assert.match(workflow,/PAYSTACK_LIVE_APPROVED="false"/);
 assert.match(workflow,/worker && npx wrangler deploy --env staging --secrets-file/);
 assert.doesNotMatch(workflow,/wrangler deploy --env production|wrangler deploy --env live|wrangler deploy --env prod/);
 assert.match(workflow,/Cloudflare did not confirm isolated staging Worker target/);
});

test("Live webhook smoke requires exact QA origin and a test-only merchant key",async()=>{
 await assert.rejects(()=>probeQaStagingWebhook({baseUrl:"https://app.edusentia.com",key}),/exact isolated QA staging origin/);
 await assert.rejects(()=>probeQaStagingWebhook({key:"sk_live_not_allowed"}),/Paystack TEST API secret/);
});

test("Synthetic HTTP probe tests raw-body legacy HMAC, no downgrade and no payment",async()=>{
 const calls=[];
 const mock=async(url,options)=>{
   assert.equal(url,origin+"/api/billing/paystack/webhook");
   assert.equal(options.method,"POST");
   assert.equal(options.redirect,"error");
   const body=String(options.body||"");
   const headers=new Headers(options.headers);
   const signed=headers.get("x-paystack-signature")||"";
   const modern=headers.get("paystack-signature")||"";
   const valid=createHmac("sha512",key).update(body).digest("hex");
   calls.push({method:options.method,raw:body,signed:signed===valid,modern:!!modern});
   const response=(status,body)=>new Response(JSON.stringify(body),{status});
   if(modern)return response(403,{error:{code:"invalid_signature"}});
   if(signed!==valid)return response(403,{error:{code:"invalid_signature"}});
   let payload;
   try{payload=JSON.parse(body);}catch{return response(400,{error:{code:"invalid_webhook_payload"}});}
   if(payload.event==="ping"||payload.data?.reference==="EDS-INVALID-QA-FIXTURE")
     return response(200,{ok:true,ignored:true});
   throw Error("Unexpected test payload: no real charge.success should be processed");
 };
 const result=await probeQaStagingWebhook({key,fetchFn:mock});
 assert.equal(result.ok,true);
 assert.equal(result.checks,6);
 assert.equal(result.paid,false);
 assert.equal(result.realProviderDeliveryVerified,false);
 assert.equal(calls.length,6);
 assert.ok(calls.some(c=>c.modern&&c.signed));
 assert.ok(calls.some(c=>c.raw.includes("EDS-INVALID-QA-FIXTURE")&&c.signed));
});
