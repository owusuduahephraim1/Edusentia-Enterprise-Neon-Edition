import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

// Offline, exercising the real Worker dispatcher. No live Resend, Neon or
// applicant account can be accessed. All IDs and recipients are synthetic.
const src=fs.readFileSync("worker/src/applicant-outbox.ts","utf8");
const js=stripTypeScriptTypes(src,{mode:"transform"})
  .replace(/^import[\s\S]*?;$/gm,"")
  .replace(/^export /gm,"");
const registration="11111111-1111-4111-8111-111111111111";
const delivery="22222222-2222-4222-8222-222222222222";
const lease="33333333-3333-4333-8333-333333333333";
const token="a1".repeat(32);
const env={
  APPLICANT_VERIFICATION_OUTBOX_ENABLED:"true",
  SESSION_PEPPER:"synthetic-pepper-".repeat(4),
  RESEND_API_KEY:"synthetic-test-only",
  EMAIL_FROM:"Edusentia QA <test@verified.example.test>"
};

function testHarness(responseFactory,options={}){
  const calls=[],queries=[],finalized=[],reconciled=[];
  let claims=0;
  const mockSql=async(strings,...params)=>{
    const source=strings.join("$").replace(/\s+/g," ");
    queries.push({source,params});
    if(source.includes("with candidate as (")&&source.includes("update platform.applicant_verification_deliveries")){
      if(options.noClaim||claims>0&&!options.allowSecondClaim)return [];
      claims++;
      return [{id:delivery,registration_id:registration,attempts:claims,
        created_at:new Date(Date.now()-40_000).toISOString(),lease_token:lease}];
    }
    if(source.includes("select a.email_normalized,r.school_name"))
      return [{email_normalized:"owner@example.test",school_name:"Synthetic Academy"}];
    if(source.includes("with prior_event as")){
      reconciled.push(params);
      return [{suppressed:0}];
    }
    if(source.includes("update platform.applicant_verification_deliveries")){
      finalized.push({source,params});
      return [{id:delivery}];
    }
    if(source.includes("to_regclass("))
      return [{delivery_table:true,webhook_table:true,migration_recorded:true,account_link:true}];
    if(source.includes("from platform.applicant_verification_deliveries")&&source.includes("limit"))
      return [{id:delivery}];
    throw Error("Unexpected SQL in offline harness");
  };
  const context={
    AbortSignal,URL,Date,JSON,Math,Number,String,Error,Promise,Object,
    crypto:{randomUUID:()=>lease},
    deriveApplicantDeliveryToken:async()=>token,
    applicantDeliveryIdempotencyKey:id=>"qa-outbox-"+id,
    classifyApplicantProviderOutcome:(code)=>{
      if(code===null)return "ambiguous";
      if(code>=200&&code<300)return "accepted";
      if(code===429||code>=500)return "retry";
      return "terminal";
    },
    nextApplicantDeliveryRetry:(attempts)=>{
      if(attempts>=5)return {retry:false,reason:"exhausted",delayMs:0};
      return {retry:true,reason:"retry",delayMs:90_000*attempts};
    },
    sha256Hex:async()=> "b2".repeat(32),
    fetch:async(url,options)=>{
      calls.push({url,options});
      return responseFactory();
    }
  };
  const api=vm.runInNewContext(js+
    "\n({attemptApplicantDelivery,dispatchDueApplicantDeliveries,applicantOutboxInstalled,applicantOutboxEnabled})",
    context,{filename:"applicant-outbox-smoke.cjs"});
  return {api,sql:mockSql,calls,queries,finalized,reconciled};
}
const link=token=>"https://staging.example.test/applicant-setup.html?token="+token;

test("flag disabled never touches SQL or Resend",async()=>{
  const h=testHarness(()=>{throw Error("should not send")});
  const result=await h.api.attemptApplicantDelivery(
    {...env,APPLICANT_VERIFICATION_OUTBOX_ENABLED:"false"},h.sql,delivery,link);
  assert.equal(result,"skipped");
  assert.equal(h.calls.length,0);
  assert.equal(h.queries.length,0);
});

test("valid 201 with provider ID accepts one and only one delivery, with a stable key",async()=>{
  const h=testHarness(()=>({ok:true,status:201,json:async()=>({id:"email_synthetic_001"})}));
  const result=await h.api.attemptApplicantDelivery(env,h.sql,delivery,link);
  assert.equal(result,"accepted");
  assert.equal(h.calls.length,1);
  assert.equal(h.finalized.length,1);
  assert.equal(h.reconciled.length,1,"Check signed early provider suppression events after acceptance");
  assert.equal(h.finalized[0].params[0],"accepted");
  assert.equal(h.finalized[0].params[2],"email_synthetic_001");
  assert.equal(h.calls[0].options.headers["idempotency-key"],"qa-outbox-"+delivery);
  assert.equal(h.calls[0].url,"https://api.resend.com/emails");
  assert.equal(JSON.parse(h.calls[0].options.body).to[0],"owner@example.test");
  assert.match(JSON.parse(h.calls[0].options.body).text,/applicant-setup\.html\?token=/);
  assert.equal(await h.api.attemptApplicantDelivery(env,h.sql,delivery,link),"skipped");
  assert.equal(h.calls.length,1);
});

for(const status of [429,500,503]){
  test("provider "+status+" schedules a bounded retry with same lease",async()=>{
    const h=testHarness(()=>({ok:false,status,json:async()=>({})}));
    assert.equal(await h.api.attemptApplicantDelivery(env,h.sql,delivery,link),"retry");
    assert.equal(h.finalized[0].params[0],"retry");
    assert.ok(h.finalized[0].params[1]>=90_000);
  });
}
test("network timeout and lost provider response never change delivery key",async()=>{
  const h=testHarness(()=>{throw Error("simulated dropped response")});
  assert.equal(await h.api.attemptApplicantDelivery(env,h.sql,delivery,link),"retry");
  assert.equal(h.finalized[0].params[0],"retry");
  assert.equal(h.calls[0].options.headers["idempotency-key"],"qa-outbox-"+delivery);
});
test("ambiguous 201 without provider ID must not mark delivered",async()=>{
  const h=testHarness(()=>({ok:true,status:201,json:async()=>({})}));
  assert.equal(await h.api.attemptApplicantDelivery(env,h.sql,delivery,link),"retry");
  assert.equal(h.finalized[0].params[0],"retry");
});
test("provider hard 403 never triggers an automatic retry",async()=>{
  const h=testHarness(()=>({ok:false,status:403,json:async()=>({})}));
  assert.equal(await h.api.attemptApplicantDelivery(env,h.sql,delivery,link),"terminal");
  assert.equal(h.finalized[0].params[0],"failed");
  assert.equal(h.finalized[0].params[4],"provider_rejected");
});
test("concurrent duplicate claim loss sends no email",async()=>{
  const h=testHarness(()=>{throw Error("unexpected")},{noClaim:true});
  assert.equal(await h.api.attemptApplicantDelivery(env,h.sql,delivery,link),"skipped");
  assert.equal(h.calls.length,0);
});
test("missing sender credentials never call provider",async()=>{
  const h=testHarness(()=>{throw Error("unexpected")});
  assert.equal(await h.api.attemptApplicantDelivery({...env,RESEND_API_KEY:""},h.sql,delivery,link),"terminal");
  assert.equal(h.calls.length,0);
  assert.equal(h.finalized[0].params[0],"failed");
});
test("outbox schema and migration must both exist before scheduler reads jobs",async()=>{
  const h=testHarness(()=>({ok:true,status:201,json:async()=>({id:"msg"})}));
  assert.equal(await h.api.applicantOutboxInstalled(h.sql),true);
  const result=await h.api.dispatchDueApplicantDeliveries(env,h.sql,link);
  assert.equal(result.enabled,true);
  assert.equal(result.accepted,1);
  assert.equal(result.processed,1);
});
test("master schema is a separately gated proposal, not automatically installed",()=>{
  const sql=fs.readFileSync("database/proposed/0025n_applicant_verification_outbox.sql","utf8");
  assert.match(sql,/status in \('queued','sending','retry','accepted'/);
  assert.match(sql,/lease_token uuid/);
  assert.match(sql,/unique index.*active_delivery/);
  assert.match(sql,/revoke all on platform\.applicant_verification_deliveries from public/i);
  assert.equal(fs.readdirSync("database/migrations").some(x=>x.startsWith("0025n_applicant_verification_outbox")),false);
});
test("route enforcement requires an explicit independent delivery flag",()=>{
  const handler=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
  assert.match(handler,/!applicantOutboxEnabled\(env\)/);
  assert.match(handler,/await applicantOutboxInstalled\(sql\)/);
  assert.match(handler,/await sql\.transaction\(\[/);
  assert.match(handler,/enqueueApplicantResend/);
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.notEqual(cfg.vars.APPLICANT_VERIFICATION_OUTBOX_ENABLED,"true");
  assert.notEqual(cfg.env.staging.vars.APPLICANT_VERIFICATION_OUTBOX_ENABLED,"true");
});
