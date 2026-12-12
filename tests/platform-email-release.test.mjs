import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {APPROVED_VERSION as PREVIOUS_LIVE} from "../scripts/public-ghs-postrelease-audit.mjs";
import {BASELINE_VERSION} from "../scripts/frihands-gh2-build-frozen-candidate.mjs";
import {HASH} from "../scripts/public-ghs-candidate-metadata.mjs";
import {compareEmailOnly} from "../scripts/platform-email-live-metadata.mjs";
import {buildEmailConfig,ownerScope} from "../scripts/platform-email-upload-live.mjs";
import {promoteEmailOnly} from "../scripts/platform-email-promote-rollback.mjs";
const id="11111111-2222-4333-8444-555555555555";
const secretNames=["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER",
 "RESEND_API_KEY","EMAIL_FROM","PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET",
 "TURNSTILE_SECRET"];
const secret=secretNames.map(name=>({name,type:"secret_text"}));
const resource=[{name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"},
 {name:"AI",type:"ai"}];
const plain=(obj)=>Object.entries(obj).map(([name,text])=>({name,type:"plain_text",text}));
const preserved={
 APP_ORIGIN:"https://app.edusentia.com",ADDITIONAL_APP_ORIGINS:"",
 APP_BASE_PATH:"/Edusentia-Enterprise-Neon-Edition",
 APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
 SESSION_COOKIE_NAME:"__Host-edusentia_session",
 TENANT_TEMPLATE_DATABASE:"edusentia_tenant_template"
};
const flags={
 SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
 BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",
 PAYSTACK_LIVE_APPROVED:"true",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
 PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
 PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
 PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
 PAYSTACK_COMMERCIAL_PRICE_SHA256:HASH,
 PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
 PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
 PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:""
};
const old={id:PREVIOUS_LIVE,bindings:[...secret,...resource,...plain(preserved),...plain(flags)]};
const baseline={id:BASELINE_VERSION,bindings:[...secret,...resource,...plain(preserved)]};
const next={id,bindings:[...old.bindings,{type:"plain_text",name:"PLATFORM_EMAIL_NOTIFICATIONS_ENABLED",text:"true"}]};
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 PLATFORM_EMAIL_RELEASE_ACTION:"AUTHORIZE_PLATFORM_EMAIL_PRODUCTION_RELEASE",
 PLATFORM_EMAIL_DB_MIGRATION_PASSED:"true",
 PLATFORM_EMAIL_COMMERCIAL_PREFLIGHT_PASSED:"true",
 GITHUB_RUN_ID:"123",
 PLATFORM_EMAIL_CANDIDATE_VERSION:id,
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
 CLOUDFLARE_API_TOKEN:"synthetic-cloudflare-key",
 PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_synthetic_key",
 PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET:"whsec_synthetic_key"
};
test("Exact current commercial version plus ONE new platform email binding accepted",()=>{
 const r=compareEmailOnly(old,next,baseline,id);
 assert.equal(r.billingUntouched,true);
 assert.equal(r.rollbackTarget,PREVIOUS_LIVE);
 assert.equal(r.notificationOptIn,true);
});
test("No weakened Paystack, pricing, R2, secret or applicant binding accepted",()=>{
 for(const name of ["BILLING_CHECKOUT_ENABLED",
  "PAYSTACK_COMMERCIAL_PRICE_SHA256","SCHOOL_APPLICANT_LOGIN_ENABLED"]){
  const modified=structuredClone(next);
  modified.bindings.find(b=>b.name===name).text="drift";
  assert.throws(()=>compareEmailOnly(old,modified,baseline,id));
 }
 const removedSecret=structuredClone(next);
 removedSecret.bindings=removedSecret.bindings.filter(b=>b.name!=="RESEND_API_KEY");
 assert.throws(()=>compareEmailOnly(old,removedSecret,baseline,id));
 const extra=structuredClone(next);
 extra.bindings.push({name:"STAGING_QA_KEY",type:"secret_text"});
 assert.throws(()=>compareEmailOnly(old,extra,baseline,id));
});
test("Only owner on main with migration and Live preflight may create candidate",()=>{
 assert.equal(ownerScope(env),true);
 for(const patch of [
  {GITHUB_ACTOR:"other"}, {GITHUB_REF:"refs/heads/dev"},
  {PLATFORM_EMAIL_DB_MIGRATION_PASSED:"false"},
  {PLATFORM_EMAIL_COMMERCIAL_PREFLIGHT_PASSED:"false"}
 ])assert.throws(()=>ownerScope({...env,...patch}),/OWNER_PROTECTED/);
});
test("Only email flag changes in an otherwise identical commercial Live upload",()=>{
 const cfg=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
 cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED="true";
 cfg.vars.SCHOOL_ACCESS_GATE_ENABLED="true";
 cfg.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED="false";
 const uploaded=buildEmailConfig(cfg,env);
 assert.equal(uploaded.vars.BILLING_CHECKOUT_ENABLED,"true");
 assert.equal(uploaded.vars.PAYSTACK_MODE,"live");
 assert.equal(uploaded.vars.PAYSTACK_COMMERCIAL_RELEASE,"public-ghs-v1");
 assert.equal(uploaded.vars.PAYSTACK_COMMERCIAL_PRICE_SHA256,HASH);
 assert.equal(uploaded.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED,"true");
 assert.equal(uploaded.preview_urls,false);
 assert.equal(cfg.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED,"false");
});
test("Protected email promotion retains Live billing rollback on success",async()=>{
 let serving=PREVIOUS_LIVE;
 const changes=[];
 const r=await promoteEmailOnly(env,{
  getServing:async()=>serving,
  deployVersion:async id=>{changes.push(id);serving=id;},
  attest:async()=>({ok:true}),
  smoke:async()=>({ok:true}),
  negative:async()=>true
 });
 assert.equal(r.ok,true);
 assert.equal(r.original,PREVIOUS_LIVE);
 assert.equal(r.billingLivePreserved,true);
 assert.equal(serving,id);
 assert.deepEqual(changes,[id]);
});
test("Failed postrelease anonymous access check reverts to Live payment-enabled version",async()=>{
 let serving=PREVIOUS_LIVE;
 const changes=[];
 await assert.rejects(promoteEmailOnly(env,{
  getServing:async()=>serving,
  deployVersion:async v=>{changes.push(v);serving=v;},
  attest:async()=>({ok:true}),
  smoke:async()=>true,
  negative:async()=>{throw Error("UNSAFE_NOTIFICATION_HISTORY_EXPOSED");}
 }),/FEC_RELEASE_FAILED_ORIGINAL_100PCT_ROLLBACK_VERIFIED/);
 assert.equal(serving,PREVIOUS_LIVE);
 assert.deepEqual(changes,[id,PREVIOUS_LIVE]);
});
