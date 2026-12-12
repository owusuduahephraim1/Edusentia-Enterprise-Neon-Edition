import test from "node:test";
import assert from "node:assert/strict";
import {inspectReleaseBaseline,inspectBindings,assertContext,PINNED_SERVING_VERSION} from "../scripts/applicant-selfservice-owner-preflight.mjs";

const now=Date.parse("2026-12-11T20:30:00.000Z");
const secretNames=["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER","TURNSTILE_SECRET",
  "RESEND_API_KEY","EMAIL_FROM","PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET",
  "LICENSE_RENEWAL_DATABASE_URL"];
const secrets=()=>secretNames.map(name=>({name,type:"secret_text"}));
function livePilot(){
  return [
    ...secrets(),
    {name:"SCHOOL_ACCESS_GATE_ENABLED",type:"plain_text",text:"false"},
    {name:"SCHOOL_APPLICANT_LOGIN_ENABLED",type:"plain_text",text:"false"},
    {name:"BILLING_CHECKOUT_ENABLED",type:"plain_text",text:"true"},
    {name:"APPLICANT_SETUP_URL",type:"plain_text",text:"https://app.edusentia.com/applicant-setup.html"},
    {name:"APP_ORIGIN",type:"plain_text",text:"https://owusuduahephraim1.github.io"},
    {name:"ADDITIONAL_APP_ORIGINS",type:"plain_text",text:"https://app.edusentia.com,https://edusentia-app.pages.dev"},
    {name:"PAYSTACK_MODE",type:"plain_text",text:"live"},
    {name:"PAYSTACK_LIVE_APPROVED",type:"plain_text",text:"true"},
    {name:"PAYSTACK_WEBHOOK_SIGNING_MODE",type:"plain_text",text:"modern"},
    {name:"PAYSTACK_LIVE_PILOT_SCOPE",type:"plain_text",text:"nis-enterprise-term-ghs2-v1"},
    {name:"PAYSTACK_LIVE_PILOT_EXPIRES_AT",type:"plain_text",text:"2026-12-11T09:49:03.459Z"},
    {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"}
  ];
}
function mutate(fields){
  return livePilot().map(b=>Object.hasOwn(fields,b.name)?{...b,text:fields[b.name]}:b);
}
test("preflight accepts the EXACT expired Nipe-only Live pilot actually preserved by universal SBA",()=>{
  assert.equal(PINNED_SERVING_VERSION,"dc010de6-4c78-4624-9d10-7dc84e69f5d3");
  const flags=inspectBindings(livePilot(),secrets(),now);
  assert.equal(flags.verifiedSenderPair,true);
  assert.equal(flags.applicantLoginDisabled,true);
  assert.equal(flags.schoolAccessGateDisabled,true);
  assert.equal(flags.canonicalApplicantSetup,true);
  assert.equal(flags.paymentState,"expired-live-pilot");
  assert.equal(flags.noNewPaymentAuthorization,true);
});
test("preflight accepts the fully disabled post-pilot configuration too",()=>{
  const b=mutate({
    BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
    PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
    PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_LIVE_PILOT_EXPIRES_AT:""
  });
  assert.equal(inspectBindings(b,secrets(),now).paymentState,"disabled-after-pilot");
});
test("Cloudflare version metadata may omit secrets, but independent secret inventory must prove them",()=>{
  const b=livePilot().filter(x=>x.type!=="secret_text");
  assert.equal(inspectBindings(b,secrets(),now).verifiedSenderPair,true);
  assert.throws(()=>inspectBindings(b,secrets().filter(x=>x.name!=="RESEND_API_KEY"),now));
  assert.throws(()=>inspectBindings(b,secrets().filter(x=>x.name!=="PAYSTACK_SECRET_KEY"),now));
  assert.throws(()=>inspectBindings(b,secrets().filter(x=>x.name!=="LICENSE_RENEWAL_DATABASE_URL"),now));
  assert.throws(()=>inspectBindings(livePilot().map(x=>x.name==="EMAIL_FROM"?{...x,type:"plain_text"}:x),secrets(),now));
});
test("unexpired pilot, changed payment scope, unexpected billing or domain fail closed",()=>{
  const invalid=[
    {PAYSTACK_LIVE_PILOT_EXPIRES_AT:"2027-01-01T00:00:00Z"},
    {PAYSTACK_LIVE_PILOT_SCOPE:"another-school"},
    {PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"},
    {PAYSTACK_MODE:"disabled"},
    {PAYSTACK_LIVE_APPROVED:"false"},
    {SCHOOL_ACCESS_GATE_ENABLED:"true"},
    {SCHOOL_APPLICANT_LOGIN_ENABLED:"true"},
    {APPLICANT_SETUP_URL:"https://untrusted.invalid/applicant-setup.html"},
    {BILLING_CHECKOUT_ENABLED:"unexpected"}
  ];
  for(const mutation of invalid){
    assert.throws(()=>inspectBindings(mutate(mutation),secrets(),now),JSON.stringify(mutation));
  }
  assert.throws(()=>inspectBindings([...livePilot(),livePilot()[0]],secrets(),now));
});
test("read-only audit remains owner, branch, workflow and explicit intent locked",()=>{
  const env={
    GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
    GITHUB_REF:"refs/heads/main",
    GITHUB_ACTOR:"owusuduahephraim1",
    GITHUB_EVENT_NAME:"workflow_dispatch",
    APPLICANT_RELEASE_READ_ONLY:"READ_ONLY_APPLICANT_PREFLIGHT",
    CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
    CLOUDFLARE_API_TOKEN:"test-token-only-placeholder",
    RUNNER_TEMP:"/tmp"
  };
  assert.doesNotThrow(()=>assertContext(env));
  for(const field of ["GITHUB_REF","GITHUB_ACTOR","GITHUB_EVENT_NAME",
    "APPLICANT_RELEASE_READ_ONLY","CLOUDFLARE_API_TOKEN"]){
    assert.throws(()=>assertContext({...env,[field]:"invalid"}));
  }
});

test("the pinned post-migration Worker rejects old pilots and staging or commercial flags",()=>{
  const disabled=mutate({BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
    PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
    PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_LIVE_PILOT_EXPIRES_AT:""});
  assert.equal(inspectReleaseBaseline(disabled,secrets()).noNewPaymentAuthorization,true);
  assert.throws(()=>inspectReleaseBaseline(livePilot(),secrets()));
  for(const name of ["TURNSTILE_TEST_MODE","PAYSTACK_COMMERCIAL_RELEASE","PAYSTACK_COMMERCIAL_TENANT",
    "PAYSTACK_COMMERCIAL_PILOT_ACCEPTED","APPLICANT_QA_REGISTRATION_SECRET"]){
    assert.throws(()=>inspectReleaseBaseline([...disabled,{name,type:"plain_text",text:"true"}],secrets()));
    assert.throws(()=>inspectReleaseBaseline(disabled,[...secrets(),{name,type:"secret_text"}]));
  }
});
