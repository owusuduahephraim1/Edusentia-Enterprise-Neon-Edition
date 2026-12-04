import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {validateQaTestProviderSecrets,verifyQaTestProvider} from "../scripts/paystack-qa-test-provider-readiness.mjs";
import {checkLegacySignatureWithWorker} from "../scripts/paystack-qa-legacy-webhook-signature-smoke.mjs";

const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const key="sk_test_syntheticlongkeyonly00001";
const webhook="whsec_syntheticlongkeyonly00001";
test("Read-only API key validation is separate from webhook signing readiness; checkout remains off",()=>{
  assert.deepEqual(validateQaTestProviderSecrets(key,webhook,config),
    {testKeyFormatValid:true,legacySignatureEligible:true,webhookSigningSecretFormatValid:true});
  for(const badKey of ["sk_live_do_not_accept0001","","sk_test_short"]){
    assert.throws(()=>validateQaTestProviderSecrets(badKey,webhook,config),
      /PAYSTACK_QA_TEST_SECRET_KEY/);
  }
  for(const invalidWebhook of ["whsec_short","",key,"https://example.com/paystack","whk_123456"]){
    assert.deepEqual(validateQaTestProviderSecrets(key,invalidWebhook,config),
      {testKeyFormatValid:true,legacySignatureEligible:true,webhookSigningSecretFormatValid:false});
  }
  for(const change of [
    {PAYSTACK_MODE:"test"},
    {BILLING_CHECKOUT_ENABLED:"true"},
    {PAYSTACK_LIVE_APPROVED:"true"},
    {SCHOOL_ACCESS_GATE_ENABLED:"false"}
  ]){
    const changed=structuredClone(config);
    Object.assign(changed.env.staging.vars,change);
    assert.throws(()=>validateQaTestProviderSecrets(key,webhook,changed),/must not enable staging/);
  }
});
test("Read-only provider probe uses authenticated GET and prints no customer transaction data",async()=>{
  const calls=[];
  const fetchFn=async(url,opts)=>{
    calls.push({url,method:opts.method,authorization:opts.headers.Authorization});
    return new Response(JSON.stringify({status:true,data:[]}),{status:200});
  };
  const result=await verifyQaTestProvider({secret:key,signingSecret:webhook,config,fetchFn});
  assert.deepEqual(result,{ok:true,mode:"test",checkoutEnabled:false,providerQuery:"read-only",
    legacySignatureEligible:true,webhookSigningSecretFormatValid:true});
  assert.deepEqual(calls,[{
    url:"https://api.paystack.co/transaction?perPage=1",
    method:"GET",
    authorization:"Bearer "+key
  }]);
});
test("An invalid separate webhook secret never prevents TEST API auth, but remains explicitly blocked for webhooks",async()=>{
  const calls=[];
  const fetchFn=async(url,opts)=>{
    calls.push({url,method:opts.method});
    return new Response(JSON.stringify({status:true,data:[]}),{status:200});
  };
  const result=await verifyQaTestProvider({secret:key,signingSecret:"not_a_whsec",config,fetchFn});
  assert.equal(result.ok,true);
  assert.equal(result.checkoutEnabled,false);
  assert.equal(result.webhookSigningSecretFormatValid,false);
  assert.equal(result.legacySignatureEligible,true);
  assert.deepEqual(calls,[{url:"https://api.paystack.co/transaction?perPage=1",method:"GET"}]);
});

test("Refuse provider errors, unrecognized payloads and any insecure key before a network request",async()=>{
  let calls=0;
  const never=async()=>{calls++;throw Error("no request should run");};
  await assert.rejects(()=>verifyQaTestProvider({secret:"sk_live_unsafe0000",signingSecret:webhook,config,fetchFn:never}),/PAYSTACK_QA_TEST_SECRET_KEY/);
  assert.equal(calls,0);
  for(const result of [new Response("Unauthorized",{status:401}),
    new Response(JSON.stringify({status:false,data:[]}),{status:200}),
    new Response(JSON.stringify({status:true,data:{}}),{status:200})]){
    await assert.rejects(()=>verifyQaTestProvider({secret:key,signingSecret:webhook,config,fetchFn:async()=>result}),/read-only API|unexpected read-only/);
  }
});
test("Actual Worker legacy HMAC verifier passes offline synthetic acceptance",async()=>{
  const result=await checkLegacySignatureWithWorker();
  assert.deepEqual(result,{
    ok:true,tests:6,providerCalled:false,checkoutEnabled:false,signedDeliveryVerified:false
  });
});

test("The GitHub test provider readiness workflow is opt-in, QA-only and never deploys or writes",()=>{
  const file=fs.readFileSync(".github/workflows/paystack-qa-test-provider-readiness.yml","utf8");
  assert.match(file,/vars\.PAYSTACK_QA_PROVIDER_PR_ENABLED == 'true'/);
  assert.match(file,/environment: teacher-library-staging/);
  assert.match(file,/secrets\.PAYSTACK_QA_TEST_SECRET_KEY/);
  assert.match(file,/secrets\.PAYSTACK_QA_TEST_WEBHOOK_SECRET/);
  assert.ok(file.includes("node scripts/paystack-qa-legacy-webhook-signature-smoke.mjs"));
  assert.doesNotMatch(file,/test -n "\$PAYSTACK_QA_TEST_WEBHOOK_SECRET"/);
  assert.match(file,/webhook-signing secret is optional for legacy mode/);
  assert.match(file,/edusentia_qa_auditor/);
  assert.match(file,/license_status='pending_activation'/);
  assert.match(file,/mfa_required/);
  assert.match(file,/from platform\.billing_orders/);
  assert.doesNotMatch(file,/wrangler deploy|workflow_dispatch:|INSERT INTO|UPDATE platform\.|GRANT |DELETE FROM/i);
});
