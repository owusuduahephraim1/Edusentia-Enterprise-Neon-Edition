import test from "node:test";
import assert from "node:assert/strict";
import {runResendDomainSmoke,SENDER,ENDPOINT} from "../scripts/resend-domain-inbox-smoke.mjs";

const syntheticKey="re_"+ "A".repeat(20);
const realRecipient="qa.owner@sample-inbox.org";

test("dry run never calls network and masks controlled QA inbox",async()=>{
  let calls=0;
  const result=await runResendDomainSmoke({
    send:false,env:{EDUSENTIA_QA_RECIPIENT:realRecipient},
    fetchImpl:async()=>{calls++;throw Error("network forbidden");}
  });
  assert.equal(calls,0);
  assert.equal(result.requested,false);
  assert.equal(result.mode,"dry-run");
  assert.match(result.to,/^qa\*\*\*@sample-inbox\.org$/);
  assert.equal(result.from,SENDER);
});

test("live request requires a separate explicit operator approval",async()=>{
  await assert.rejects(
    runResendDomainSmoke({send:true,
      env:{EDUSENTIA_QA_RECIPIENT:realRecipient,RESEND_API_KEY:syntheticKey},
      fetchImpl:async()=>{throw Error("network should not run");}}),
    /EDUSENTIA_QA_SEND_APPROVED=YES/
  );
});

test("live request requires staging Resend key but never embeds or displays it",async()=>{
  await assert.rejects(
    runResendDomainSmoke({send:true,env:{EDUSENTIA_QA_RECIPIENT:realRecipient,
      EDUSENTIA_QA_SEND_APPROVED:"YES"},fetchImpl:async()=>{throw Error("network");}}),
    /Missing or invalid RESEND_API_KEY/
  );
});

test("explicitly approved test makes exactly one authorized provider request",async()=>{
  const calls=[];
  const result=await runResendDomainSmoke({
    send:true,nonce:"00000000-0000-4000-8000-000000000001",
    env:{EDUSENTIA_QA_RECIPIENT:realRecipient,
      EDUSENTIA_QA_SEND_APPROVED:"YES",RESEND_API_KEY:syntheticKey},
    fetchImpl:async(url,opts)=>{
      calls.push({url,opts});
      return {ok:true,status:202};
    }
  });
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,ENDPOINT);
  const payload=JSON.parse(calls[0].opts.body);
  assert.deepEqual(payload.to,[realRecipient]);
  assert.equal(payload.from,"Edusentia <no-reply@notify.edusentia.com>");
  assert.match(payload.text,/No school registration was created/);
  assert.doesNotMatch(payload.text,/https?:\/\//);
  assert.equal(calls[0].opts.headers.authorization,"Bearer "+syntheticKey);
  assert.match(calls[0].opts.headers["idempotency-key"],/^edusentia-sender-qa-/);
  assert.equal(result.providerAccepted,true);
  assert.equal(JSON.stringify(result).includes(syntheticKey),false);
  assert.equal(JSON.stringify(result).includes(realRecipient),false);
});

test("non-acceptance returns a safe error without the secret or recipient",async()=>{
  const env={EDUSENTIA_QA_RECIPIENT:realRecipient,
    EDUSENTIA_QA_SEND_APPROVED:"YES",RESEND_API_KEY:syntheticKey};
  for(const fetchImpl of [
    async()=>({ok:false,status:429}),
    async()=>{throw Error("a network failure may contain the key "+syntheticKey);}
  ]){
    await assert.rejects(runResendDomainSmoke({send:true,env,fetchImpl}),e=>
      !String(e.message).includes(syntheticKey)&&
      !String(e.message).includes(realRecipient)&&
      /Resend did not confirm acceptance|outcome unknown/.test(e.message));
  }
});

test("blocked recipients: examples, placeholders, missing destination and no-reply sender",async()=>{
  for(const email of ["","student@example.test","test@example.com",
    "nobody@notify.edusentia.com","two@example.com,another@example.com","invalid email"]){
    await assert.rejects(runResendDomainSmoke({send:false,env:{EDUSENTIA_QA_RECIPIENT:email}}),
      /owner-controlled, deliverable real inbox/);
  }
});

test("no production auth, database or Paystack integration is modified",async()=>{
  const fs=await import("node:fs");
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
});
