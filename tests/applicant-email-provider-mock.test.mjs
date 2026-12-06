import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

// No network, Neon, live Resend key, applicant account, or production writes.
const src=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
const js=stripTypeScriptTypes(src,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const token="b2".repeat(32);
const registrationId="11111111-1111-4111-8111-111111111111";
function subjectWithMock(fetchStub){
  const context={URL,String,Error,Object,Date,Number,Boolean,JSON,
    encodeURIComponent,fetch:fetchStub,AbortSignal};
  return vm.runInNewContext(js+"\n({sendVerification,linkFor})",context,{
    filename:"applicant-email-provider-mock.test.cjs"
  });
}
function qaConfig(){
  return {...cfg.env.staging.vars,RESEND_API_KEY:"synthetic-key-not-real",
    EMAIL_FROM:"Edusentia QA <qa@verified.example.test>"};
}

test("synthetic verification email is sent only to a controlled QA inbox with canonical staging link",async()=>{
  const calls=[];
  const {sendVerification}=subjectWithMock(async(url,options)=>{
    calls.push({url,options});
    return {ok:true,status:200};
  });
  await sendVerification(qaConfig(),"school-owner@example.test","Synthetic School",token,registrationId);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,"https://api.resend.com/emails");
  assert.equal(calls[0].options.method,"POST");
  assert.equal(calls[0].options.headers.authorization,"Bearer synthetic-key-not-real");
  assert.match(calls[0].options.headers["idempotency-key"],/^edusentia-applicant-/);
  const email=JSON.parse(calls[0].options.body);
  assert.deepEqual(Array.from(email.to),["school-owner@example.test"]);
  assert.match(email.from,/qa@verified\.example\.test/);
  assert.match(email.subject,/Verify your Edusentia school application/);
  const url=new URL(email.text.match(/https:\/\/\S+/)[0]);
  assert.equal(url.origin,"https://edusentia-library-staging.pages.dev");
  assert.equal(url.pathname,"/applicant-setup.html");
  assert.equal(url.searchParams.get("token"),token);
  assert.match(email.text,/does not activate a school licence/);
});

test("missing sender credentials reject before a provider request",async()=>{
  let attempted=false;
  const {sendVerification}=subjectWithMock(async()=>{attempted=true;return {ok:true};});
  await assert.rejects(sendVerification({...qaConfig(),EMAIL_FROM:""},
    "school-owner@example.test","Synthetic School",token,registrationId),
    error=>error.code==="applicant_email_unavailable"&&error.status===503);
  assert.equal(attempted,false);
});

test("invalid link host fails before a provider request",async()=>{
  let attempted=false;
  const {sendVerification}=subjectWithMock(async()=>{attempted=true;return {ok:true};});
  await assert.rejects(sendVerification({...qaConfig(),APPLICANT_SETUP_URL:"https://evil.example/applicant-setup.html"},
    "school-owner@example.test","Synthetic School",token,registrationId),
    error=>error.code==="applicant_configuration_error"&&error.status===503);
  assert.equal(attempted,false);
});

test("provider error and transport failure fail closed without logging verification tokens",async()=>{
  for(const stub of [
    async()=>({ok:false,status:429}),
    async()=>{throw new Error("synthetic provider timeout");}
  ]){
    const {sendVerification}=subjectWithMock(stub);
    await assert.rejects(sendVerification(qaConfig(),"school-owner@example.test",
      "Synthetic School",token,registrationId),
      error=>error.code==="applicant_email_unavailable"&&error.status===503
        &&!String(error.message).includes(token));
  }
});

test("mock suite never changes production authentication or payment switches",()=>{
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
});
