import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {webcrypto} from "node:crypto";
import {stripTypeScriptTypes} from "node:module";

const src=fs.readFileSync("worker/src/applicant-resend-webhook.ts","utf8");
const js=stripTypeScriptTypes(src,{mode:"transform"})
  .replace(/^import[\s\S]*?;$/gm,"")
  .replace(/^export /gm,"");
const raw=JSON.stringify({type:"email.bounced",data:{email_id:"email_synthetic_webhook"}});
const secret="whsec_"+Buffer.from("synthetic-testing-signature-key-32bytes").toString("base64");
const id="msg_synthetic_unique_123";
const timestamp=String(Math.floor(Date.now()/1000));
const operations=[];

const cryptoContext={
  Headers,Request,Response,TextEncoder,Date,Uint8Array,
  atob,valueOf:undefined,crypto:webcrypto,
  applicantOutboxEnabled:env=>env.APPLICANT_VERIFICATION_OUTBOX_ENABLED==="true",
  applicantOutboxInstalled:async()=>true,
  db:()=>async(strings,...values)=>{
    operations.push({statement:strings.join("$").replace(/\s+/g," "),values});
    return [{recorded:1,suppressed:1}];
  }
};
const api=vm.runInNewContext(js+"\n({verifyResendSignature,handleApplicantResendWebhook})",
  cryptoContext,{filename:"applicant-webhook-qa.cjs"});

async function signatureFor(payload=raw,time=timestamp){
  const key=await webcrypto.subtle.importKey("raw",
    Buffer.from(secret.slice(6),"base64"),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes=new TextEncoder().encode(id+"."+time+"."+payload);
  return "v1,"+Buffer.from(await webcrypto.subtle.sign("HMAC",key,bytes)).toString("base64");
}
async function signedRequest(body=raw,time=timestamp,signature=null){
  return new Request("https://staging.invalid/api/applicant/resend/webhook",{
    method:"POST",headers:{
      "content-type":"application/json","svix-id":id,"svix-timestamp":time,
      "svix-signature":signature??await signatureFor(body,time)
    },body
  });
}
const enabled={APPLICANT_VERIFICATION_OUTBOX_ENABLED:"true",RESEND_WEBHOOK_SECRET:secret};

test("valid Resend Svix signature is verified over raw JSON and records only opaque IDs",async()=>{
  operations.length=0;
  const req=await signedRequest();
  const ok=await api.handleApplicantResendWebhook(req,enabled);
  assert.equal(ok.status,204);
  assert.equal(operations.length,1);
  assert.match(operations[0].statement,/insert into platform\.applicant_verification_webhook_events/);
  assert.match(operations[0].statement,/on conflict do nothing/);
  assert.ok(operations[0].values.includes("email.bounced"));
  assert.ok(operations[0].values.includes("email_synthetic_webhook"));
  assert.ok(operations[0].values.includes(id));
  assert.equal(operations[0].values.some(v=>String(v).includes("secret")),false);
});
test("tampered event is rejected before any SQL write",async()=>{
  operations.length=0;
  const tampered=JSON.stringify({type:"email.suppressed",data:{email_id:"different"}});
  const req=await signedRequest(tampered,timestamp,await signatureFor(raw,timestamp));
  assert.equal((await api.handleApplicantResendWebhook(req,enabled)).status,401);
  assert.equal(operations.length,0);
});
test("unsigned or bad-signature event is rejected before SQL",async()=>{
  operations.length=0;
  const req=new Request("https://staging.invalid/api/applicant/resend/webhook",{
    method:"POST",headers:{"content-type":"application/json"},body:raw
  });
  assert.equal((await api.handleApplicantResendWebhook(req,enabled)).status,401);
  assert.equal(operations.length,0);
});
test("expired or future signed event is rejected to prevent replay",async()=>{
  operations.length=0;
  for(const time of [
    String(Math.floor(Date.now()/1000)-10*60),
    String(Math.floor(Date.now()/1000)+10*60)
  ]){
    assert.equal((await api.handleApplicantResendWebhook(await signedRequest(raw,time),enabled)).status,401);
  }
  assert.equal(operations.length,0);
});
test("feature-disabled webhook cannot write, even if signed",async()=>{
  operations.length=0;
  assert.equal((await api.handleApplicantResendWebhook(
    await signedRequest(),{...enabled,APPLICANT_VERIFICATION_OUTBOX_ENABLED:"false"})).status,503);
  assert.equal(operations.length,0);
});
test("unknown signed event returns no content without DB writes",async()=>{
  operations.length=0;
  const other=JSON.stringify({type:"email.opened",data:{email_id:"email_synthetic_webhook"}});
  assert.equal((await api.handleApplicantResendWebhook(await signedRequest(other),enabled)).status,204);
  assert.equal(operations.length,0);
});
test("webhook route cannot be invoked without a configured signing secret",async()=>{
  operations.length=0;
  assert.equal((await api.handleApplicantResendWebhook(
    await signedRequest(),{...enabled,RESEND_WEBHOOK_SECRET:""})).status,503);
  assert.equal(operations.length,0);
});
test("master-only proposed SQL enforces replay IDs and suppression storage",()=>{
  const schema=fs.readFileSync("database/proposed/0025n_applicant_verification_outbox.sql","utf8");
  assert.match(schema,/event_id text primary key/);
  assert.match(schema,/email_suppressed_at timestamptz/);
  assert.match(schema,/revoke all on platform\.applicant_verification_webhook_events from public/);
  assert.match(src,/where d\.provider_email_id=/);
  assert.match(src,/a\.verification_delivery_id=affected\.id/);
  assert.match(src,/status in \('accepted','queued','retry','sending'\)/);
  const index=fs.readFileSync("worker/src/index.ts","utf8");
  assert.match(index,/verifiedResendWebhookRoute/);
  assert.match(index,/handleApplicantResendWebhook\(request,env\)/);
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(cfg.vars.APPLICANT_VERIFICATION_OUTBOX_ENABLED,"true");
  assert.notEqual(cfg.env.staging.vars.APPLICANT_VERIFICATION_OUTBOX_ENABLED,"true");
});
