import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {sourceMatchesServing,decodeCloudflareModule,verifyServingSource,EXPECTED_ACCOUNT_WORKER} from "../scripts/fec-gh2-serving-module-parity.mjs";
import {validateDispatch,latestServingVersion,promoteWithRollback,ORIGINAL,CONFIRM}
  from "../scripts/fec-gh2-promote-rollback.mjs";
import {validateLiveBindings,inspectCandidate} from "../scripts/fec-gh2-candidate-metadata.mjs";
import {CLOSE_CONFIRM,validateCloseOwner,validateCurrentFecPilot,closePaymentWindow}
  from "../scripts/fec-gh2-close-payment-window.mjs";

const NEW="11111111-2222-4333-8444-555555555555";
const DEP="aaaaaaa1-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const code="export default "+JSON.stringify("baseline applicant verified. ".repeat(500));
const tests=[
 "DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER","RESEND_API_KEY",
 "TURNSTILE_SECRET","PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"
].map(name=>({name,type:"secret_text"}));
const vars={
 PAYSTACK_MODE:"live",BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_LIVE_APPROVED:"true",
 PAYSTACK_LIVE_PILOT_SCOPE:"fec-starter-term-ghs2-v1",
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
 PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
 SCHOOL_ACCESS_GATE_ENABLED:"true",SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+40*60_000).toISOString()
};
function metadata(override={}){
 return {id:NEW,bindings:[
  ...Object.entries({...vars,...override}).map(([name,text])=>({name,type:"plain_text",text})),
  {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"}
 ]};
}
const requestEnv={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 GITHUB_RUN_ID:"49020000000",FEC_GH2_CONFIRMATION:CONFIRM,
 FEC_CANDIDATE_VERSION:NEW
};
test("owner-only confirmation requires main and correct actor/trigger and distinct candidate",()=>{
 assert.equal(validateDispatch(requestEnv),true);
 for(const patch of [
  {GITHUB_REPOSITORY:"someone/repo"},
  {GITHUB_ACTOR:"someone"},{GITHUB_TRIGGERING_ACTOR:"someone"},
  {GITHUB_REF:"refs/heads/preview"},
  {GITHUB_EVENT_NAME:"pull_request"},
  {FEC_GH2_CONFIRMATION:"AUTHORIZE_PUBLIC_CHECKOUT"},
  {FEC_GH2_CONFIRMATION:""},{FEC_CANDIDATE_VERSION:ORIGINAL},
  {FEC_CANDIDATE_VERSION:"not-a-uuid"}
 ])assert.throws(()=>validateDispatch({...requestEnv,...patch}));
});
test("serving version chosen by newest deployment timestamp, exactly one 100% allocation",()=>{
 const a={deployments:[
  {id:DEP,created_on:"2026-12-12T19:00:00Z",versions:[{version_id:ORIGINAL,percentage:100}]},
  {id:"aaaaaaaa-1111-4111-8111-111111111111",created_on:"2026-12-12T18:00:00Z",
   versions:[{version_id:NEW,percentage:100}]}
 ]};
 assert.equal(latestServingVersion(a),ORIGINAL);
 for(const broken of [
  {deployments:[]},
  {deployments:[{...a.deployments[0],versions:[{version_id:ORIGINAL,percentage:99}]}]},
  {deployments:[{...a.deployments[0],versions:[{version_id:ORIGINAL,percentage:50},{version_id:NEW,percentage:50}]}]},
  {deployments:[a.deployments[0],a.deployments[0]]},
  {deployments:[{...a.deployments[0],created_on:"bad-date"}]}
 ])assert.throws(()=>latestServingVersion(broken));
});
test("Cloudflare actual version module schema uses content_base64, and decoded bytes must match exactly",()=>{
 assert.equal(EXPECTED_ACCOUNT_WORKER,"edusentia-enterprise-neon-api");
 const valid=Buffer.from(code,"utf8").toString("base64");
 assert.deepEqual(decodeCloudflareModule({name:"index.js",content_type:"application/javascript+module",content_base64:valid}),Buffer.from(code));
 assert.equal(sourceMatchesServing({localCode:code,
  modules:[{name:"index.js",content_type:"application/javascript+module",content_base64:valid}]}).match,true);
 assert.equal(sourceMatchesServing({localCode:code,
  modules:[{name:"_headers",content_type:"text/plain",content_base64:Buffer.from("cache-control: no-cache").toString("base64")},
    {name:"index.js",content_type:"application/javascript+module",content_base64:valid}]}).match,true);
 assert.throws(()=>sourceMatchesServing({localCode:code,
  modules:[{name:"index.js",content_type:"application/javascript+module",content_base64:Buffer.from(code+"x").toString("base64")}]}),
   /FEC_SOURCE_PARITY_FROZEN_BUNDLE_DIFFERS_FROM_SERVING/);
 assert.throws(()=>sourceMatchesServing({localCode:code,
  modules:[{name:"index.js",content_type:"application/javascript+module",content:code}]}),
  /FEC_SOURCE_PARITY_CLOUDFLARE_MODULE_BYTES_MISSING/,
  "Old test fixture using content must NOT falsely pass production Cloudflare version parity");
 assert.throws(()=>sourceMatchesServing({localCode:code,modules:[
  {name:"index.js",content_type:"application/javascript+module",content_base64:valid},
  {name:"duplicate.js",content_type:"application/javascript+module",content_base64:valid}
 ]}),/FEC_SOURCE_PARITY_FROZEN_BUNDLE_DIFFERS_FROM_SERVING/);
 assert.throws(()=>sourceMatchesServing({localCode:code,modules:[]}),/FEC_SOURCE_PARITY_SOURCE_MODULES_NOT_RETRIEVED/);
 assert.throws(()=>sourceMatchesServing({localCode:"tiny",modules:[
  {name:"index.js",content_type:"application/javascript+module",content_base64:valid}
 ]}),/FEC_SOURCE_PARITY_SOURCE_MODULES_NOT_RETRIEVED/);
});
test("reject missing, malformed or noncanonical Cloudflare base64 bytes without weakening parity",()=>{
 for(const bad of ["","not/base64??","===="," YWJj", "YWJj ", "YQ=", "YQ===","YQ==\n",true,null]){
   assert.throws(()=>decodeCloudflareModule({
     name:"index.js",content_type:"application/javascript+module",content_base64:bad
   }),/FEC_SOURCE_PARITY_CLOUDFLARE_MODULE_/);
 }
 assert.equal(decodeCloudflareModule({
   name:"_headers",content_type:"text/plain",content_base64:Buffer.from("ok").toString("base64")
 }),null);
});
test("live Cloudflare version module read is GET only; identity and source byte hash mandatory",async()=>{
 const urlEnv={CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"synthetic-api-token-only-test-token"};
 const log=[];
 const z=await verifyServingSource(urlEnv,{localCode:code,fetcher:async(url,opts)=>{
  log.push({url,method:opts.method});
  return new Response(JSON.stringify({success:true,result:{id:ORIGINAL,modules:[
   {name:"index.js",content_type:"application/javascript+module",content_base64:Buffer.from(code,"utf8").toString("base64")}
  ]}}),{status:200});
 }});
 assert.equal(z.verified,true);
 assert.equal(log.length,1);
 assert.equal(log[0].method,"GET");
 assert.match(log[0].url,/include=modules/);
 assert.match(log[0].url,/80d5bb58/);
});
test("only FEC26 one-hour exact Live bindings and known secret descriptors are accepted",()=>{
 assert.equal(validateLiveBindings(metadata(),{candidate:NEW,secretInventory:tests}).ok,true);
 for(const wrong of [
  {PAYSTACK_MODE:"disabled"},{BILLING_CHECKOUT_ENABLED:"false"},
  {PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1"},
  {PAYSTACK_LIVE_PILOT_SCOPE:"all-schools"},
  {PAYSTACK_LIVE_APPROVED:"false"},
  {PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy"},
  {SCHOOL_APPLICANT_LOGIN_ENABLED:"false"},
  {SCHOOL_ACCESS_GATE_ENABLED:"false"},
  {PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()+3*3600000).toISOString()},
  {PAYSTACK_LIVE_PILOT_EXPIRES_AT:new Date(Date.now()-2000).toISOString()}
 ])assert.throws(()=>validateLiveBindings(metadata(wrong),{candidate:NEW,secretInventory:tests}));
 assert.throws(()=>validateLiveBindings(metadata(),{candidate:NEW,secretInventory:tests.slice(1)}));
 assert.throws(()=>validateLiveBindings({...metadata(),bindings:[
  ...metadata().bindings,{name:"PAYSTACK_COMMERCIAL_RELEASE",type:"plain_text",text:"public-ghs-v1"}
 ]},{candidate:NEW,secretInventory:tests}));
});
test("inactive candidate version metadata and secrets only retrieved via protected Cloudflare GET",async()=>{
 const access={CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"synthetic-read-token-valid",FEC_CANDIDATE_VERSION:NEW};
 const calls=[];
 const x=await inspectCandidate(access,{fetcher:async(url,opts)=>{
  calls.push({url,method:opts.method});
  const result=url.endsWith("/secrets")?tests:metadata();
  return new Response(JSON.stringify({success:true,result}),{status:200});
 }});
 assert.equal(x.ok,true);
 assert.equal(calls.length,2);
 assert.ok(calls.every(c=>c.method==="GET"));
 assert.ok(calls.every(c=>c.url.startsWith("https://api.cloudflare.com/")));
});
test("successful single FEC promotion proves health and active candidate; no real Paystack transaction",async()=>{
 let active=ORIGINAL,restores=0,smokes=0,probe=0;
 const x=await promoteWithRollback({candidate:NEW,
  serving:async()=>active,
  promote:async(id)=>{active=id;},
  rollback:async()=>{restores++;active=ORIGINAL;},
  smoke:async()=>{smokes++;},
  afterPromotion:async()=>{probe++;}
 });
 assert.equal(x.ok,true);
 assert.equal(x.paymentInitiated,false);
 assert.equal(x.original,ORIGINAL);
 assert.equal(active,NEW);
 assert.equal(restores,0);
 assert.equal(smokes,1);
 assert.equal(probe,1);
});
test("failure AFTER production traffic switch performs real rollback callback and reattests 100% original",async()=>{
 for(const phase of ["promote","verify","smoke","nonpayment-probe","final-check"]){
  let active=ORIGINAL,called=0,smokes=0,checks=0;
  await assert.rejects(promoteWithRollback({candidate:NEW,
   serving:async()=>{
    checks++;
    return phase==="verify"&&checks===2?ORIGINAL:
      phase==="final-check"&&checks===3?ORIGINAL:active;
   },
   promote:async()=>{active=NEW;if(phase==="promote")throw Error("command uncertain");},
   rollback:async(id)=>{called++;assert.equal(id,ORIGINAL);active=ORIGINAL;},
   smoke:async()=>{smokes++;if(phase==="smoke"&&smokes===1)throw Error("health failed");},
   afterPromotion:async()=>{if(phase==="nonpayment-probe")throw Error("probe failed");}
  }),/FEC_RELEASE_FAILED_ORIGINAL_100PCT_ROLLBACK_VERIFIED/);
  assert.equal(called,1,phase);
  assert.equal(active,ORIGINAL,phase);
 }
});
test("failed or unverified emergency rollback always reports critical no-go",async()=>{
 let active=ORIGINAL;
 await assert.rejects(promoteWithRollback({candidate:NEW,
  serving:async()=>active,promote:async()=>{active=NEW;},
  rollback:async()=>{throw Error("rollback command failed");},
  smoke:async()=>{throw Error("health failed");},
  afterPromotion:async()=>{}
 }),/FEC_RELEASE_ROLLBACK_UNVERIFIED_MANUAL_INTERVENTION_REQUIRED/);
});
test("no branch CI or push can enable a real-money checkout",()=>{
 const workflow=fs.readFileSync(".github/workflows/frihands-gh2-owner-live-release.yml","utf8");
 assert.match(workflow,/environment:\s*\n\s+name: paystack-live-verification/);
 assert.match(workflow,/inputs\.confirmation == 'AUTHORIZE_FEC26_GH2_ONE_PAYMENT_WINDOW'/);
 assert.match(workflow,/github.triggering_actor == github.actor/);
 assert.match(workflow,/wrangler deploy --dry-run/);
 assert.match(workflow,/fec-gh2-serving-module-parity\.mjs/);
 assert.match(workflow,/fec-gh2-promote-rollback\.mjs/);
 assert.match(workflow,/fec-gh2-candidate-metadata\.mjs/);
 assert.match(workflow,/wrangler@4\.151\.3 versions upload/);
 assert.match(workflow,/FEC_GH2_CONFIRMATION:/);
 assert.match(workflow,/PAYSTACK_LIVE_PILOT_SCOPE="fec-starter-term-ghs2-v1"/);
 assert.doesNotMatch(workflow,/curl -X POST.*api\.paystack\.co|transaction\/initialize.*node|APPROVE_PUBLIC_COMMERCIAL/);
});

test("protected close action never substitutes an unrelated live Worker for the FEC26 candidate",()=>{
 const env={...requestEnv,FEC_CLOSE_CONFIRMATION:CLOSE_CONFIRM};
 assert.equal(validateCloseOwner(env),true);
 for(const patch of [
  {GITHUB_REF:"refs/heads/dev"},{GITHUB_ACTOR:"another"},
  {GITHUB_EVENT_NAME:"push"},{FEC_CLOSE_CONFIRMATION:"CLOSE_ALL_PAYMENTS"}
 ])assert.throws(()=>validateCloseOwner({...env,...patch}));
 assert.equal(validateCurrentFecPilot(metadata()),true);
 assert.throws(()=>validateCurrentFecPilot(metadata({PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1"})));
 assert.throws(()=>validateCurrentFecPilot(metadata({PAYSTACK_MODE:"disabled"})));
});
test("owner may close FEC-only checkout immediately or after real settlement without touching payments",async()=>{
 let current=NEW,restores=0,health=0;
 const result=await closePaymentWindow({
  current:async()=>current,version:async()=>metadata(),
  restore:async id=>{assert.equal(id,ORIGINAL);restores++;current=id;},
  health:async()=>{health++;}
 });
 assert.deepEqual(result,{ok:true,original:true,changed:true,transactionInitiated:false});
 assert.equal(current,ORIGINAL);assert.equal(restores,1);assert.equal(health,1);
 const noop=await closePaymentWindow({
  current:async()=>ORIGINAL,
  version:async()=>{throw Error("should not inspect pilot");},
  restore:async()=>{throw Error("should not change traffic");},
  health:async()=>{}
 });
 assert.equal(noop.changed,false);
});
test("postpayment closure refuses unrelated Worker and fails if rollback is not 100% verified",async()=>{
 await assert.rejects(closePaymentWindow({
  current:async()=>NEW,
  version:async()=>metadata({PAYSTACK_LIVE_PILOT_SCOPE:"all-schools"}),
  restore:async()=>{throw Error("should not run");},health:async()=>{}
 }),/FEC_CLOSE_UNAUTHORIZED_OR_WRONG_ACTIVE_SCOPE/);
 await assert.rejects(closePaymentWindow({
  current:async()=>NEW,
  version:async()=>metadata(),
  restore:async()=>{},
  health:async()=>{}
 }),/FEC_CLOSE_RESTORE_NOT_SERVING_CRITICAL/);
 const workflow=fs.readFileSync(".github/workflows/frihands-gh2-close-live-window.yml","utf8");
 assert.match(workflow,/environment:\s*\n\s+name: paystack-live-verification/);
 assert.match(workflow,/RESTORE_FEC26_ORIGINAL_PAYMENT_OFF_WORKER/);
 assert.match(workflow,/github.triggering_actor == github.actor/);
 assert.doesNotMatch(workflow,/PAYSTACK_SECRET_KEY|transaction\/initialize|PAYSTACK_MODE=live|--env production/);
});
