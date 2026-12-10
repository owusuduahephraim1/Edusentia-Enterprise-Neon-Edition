import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {
  auditLiveGhs2Payment,validatePilotConfiguration,
  attestLiveGhs2Payment
} from "../scripts/paystack-live-ghs2-readonly-proof.mjs";

const env={
  PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_synthetic_not_a_real_merchant_secret",
  PAYSTACK_LIVE_PILOT_REFERENCE:"merchantpilot_1234ABCD",
  PAYSTACK_LIVE_PILOT_OWNER_APPROVAL:"VERIFY_ONE_EXISTING_GHS2_PAYMENT_READ_ONLY"
};
const payload=()=>({
  status:true,
  data:{reference:env.PAYSTACK_LIVE_PILOT_REFERENCE,
    status:"success",domain:"live",currency:"GHS",amount:200,plan:null,
    customer:{email:"synthetic-private-email@example.com"},
    authorization:{authorization_code:"synthetic-do-not-log"}}
});
test("strictly read-only provider GET attests exact GHS 2 live payment without logging private provider data",async()=>{
  let requests=0;
  const result=await auditLiveGhs2Payment({env,fetcher:async(url,options)=>{
    requests++;
    assert.equal(options.method,"GET");
    assert.equal(options.redirect,"error");
    assert.equal(url,"https://api.paystack.co/transaction/verify/"+env.PAYSTACK_LIVE_PILOT_REFERENCE);
    assert.equal(options.headers.Authorization,"Bearer "+env.PAYSTACK_LIVE_PILOT_SECRET_KEY);
    return {status:200,ok:true,json:async()=>payload()};
  }});
  assert.equal(requests,1);
  assert.equal(result.providerVerified,true);
  assert.equal(result.amountMinor,200);
  assert.equal(result.mode,"live");
  assert.equal(result.schoolLicenceActivated,false);
  assert.equal(result.webhookVerified,false);
  assert.equal(result.billingLedgerVerified,false);
  assert.equal(result.commercialReleaseApproved,false);
  assert.doesNotMatch(JSON.stringify(result),/merchantpilot|synthetic-private|authorization_code|merchant_secret/);
});
test("configuration refuses an unapproved run, missing key, test-mode key, and school-ledger reference",()=>{
  for(const bad of [
    {PAYSTACK_LIVE_PILOT_OWNER_APPROVAL:""},
    {PAYSTACK_LIVE_PILOT_OWNER_APPROVAL:"VERIFY_ONE_EXISTING_GHS1_PAYMENT_READ_ONLY"},
    {PAYSTACK_LIVE_PILOT_OWNER_APPROVAL:"VERIFY_ONE_EXISTING_GHS20_PAYMENT_READ_ONLY"},
    {PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_test_test_test_test_test"},
    {PAYSTACK_LIVE_PILOT_SECRET_KEY:""},
    {PAYSTACK_LIVE_PILOT_REFERENCE:"EDS-00000000-0000-4000-8000-000000000001"},
    {PAYSTACK_LIVE_PILOT_REFERENCE:"EDSQA-00000000"},
    {PAYSTACK_LIVE_PILOT_REFERENCE:"bad/../../ref"}
  ])assert.throws(()=>validatePilotConfiguration({...env,...bad}));
});
test("provider verification refuses wrong amount, reference, domain, status, currency, and recurring plans",()=>{
  const changes=[
    {amount:99},{amount:100},{amount:199},{amount:201},{amount:2000},{amount:29900},
    {reference:"otherpilot_5678ABCD"},
    {domain:"test"},{status:"pending"},{currency:"NGN"},
    {plan:{id:12}}
  ];
  for(const changed of changes)assert.throws(()=>
    attestLiveGhs2Payment({...payload(),data:{...payload().data,...changed}},
      env.PAYSTACK_LIVE_PILOT_REFERENCE));
});
test("provider failures remain closed, with no fallback to transaction creation",async()=>{
  await assert.rejects(auditLiveGhs2Payment({env,fetcher:async()=>({
    status:401,ok:false,json:async()=>payload()
  })}),/PILOT_PROVIDER_READ_REFUSED/);
  await assert.rejects(auditLiveGhs2Payment({env,fetcher:async()=>{throw Error("private key in error");}}),
    /PILOT_PROVIDER_READ_UNAVAILABLE/);
  await assert.rejects(auditLiveGhs2Payment({env,fetcher:async()=>({
    status:200,ok:true,json:async()=>({status:false})
  })}),/PILOT_PROVIDER_VERIFICATION_UNSUCCESSFUL/);
  const source=readFileSync("scripts/paystack-live-ghs2-readonly-proof.mjs","utf8");
  assert.doesNotMatch(source,/\bPOST\b|\bPUT\b|\bPATCH\b|\bDELETE\b|neon\(|wrangler\s+secret/);
  assert.match(source,/method:"GET"/);
  assert.doesNotMatch(source,/console\.log\(\s*payload\)|console\.log\(\s*payment\)/);
});
