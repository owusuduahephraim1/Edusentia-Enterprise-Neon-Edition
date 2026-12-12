// Synthetic-only public Paystack release contracts. Never contacts providers.
import test from "node:test";
import assert from "node:assert/strict";
import {ORIGINAL} from "../scripts/fec-gh2-promote-rollback.mjs";
import {attestCandidate,HASH} from "../scripts/public-ghs-candidate-metadata.mjs";
import {buildConfig,findNewVersion,requireOwnerUpload}
 from "../scripts/public-ghs-inactive-upload.mjs";
import {validateRelease,promotePublic} from "../scripts/public-ghs-promote-rollback.mjs";
import {assertOwner,closePublic} from "../scripts/public-ghs-emergency-close.mjs";
import {assertApprovedSourcePricing} from "../scripts/public-ghs-build-frozen-candidate.mjs";
import {readFileSync} from "node:fs";
const CANDIDATE="11111111-2222-4333-8444-555555555555";
const secretNames=["DATABASE_URL","PROVISIONER_DATABASE_URL","LICENSE_RENEWAL_DATABASE_URL",
 "SESSION_PEPPER","RESEND_API_KEY","EMAIL_FROM","TURNSTILE_SECRET",
 "PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"];
const secret=secretNames.map(name=>({name,type:"secret_text"}));
const originalPlain={
 APP_ORIGIN:"https://owusuduahephraim1.github.io",
 ADDITIONAL_APP_ORIGINS:"https://edusentia-app.pages.dev,https://app.edusentia.com",
 APP_BASE_PATH:"/Edusentia-Enterprise-Neon-Edition",
 APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
 SESSION_COOKIE_NAME:"__Host-edusentia_session",
 TENANT_TEMPLATE_DATABASE:"edusentia_tenant_template"
};
const resource=[
 {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-enterprise-neon"},
 {name:"AI",type:"ai"}
];
const pl=(fields)=>Object.entries(fields).map(([name,text])=>({name,type:"plain_text",text}));
const original={id:ORIGINAL,bindings:[...secret,...resource,...pl(originalPlain)]};
const candidateFlags={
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
const candidate={id:CANDIDATE,
 bindings:[...secret,...resource,...pl(originalPlain),...pl(candidateFlags)]};
const secretInput={
 PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_synthetic_not_real",
 PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET:"whsec_synthetic_not_real"
};
const safeOwner={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",
 GITHUB_EVENT_NAME:"workflow_dispatch",
 PUBLIC_GHS_ACTION:"AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE",
 PUBLIC_GHS_PROVIDER_AUDIT_PASS:"true",
 PUBLIC_GHS_FINAL_FINANCE_ACCEPTANCE:"true",
 PUBLIC_GHS_CANDIDATE_VERSION:CANDIDATE,
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
 CLOUDFLARE_API_TOKEN:"synthetic-not-real-cloudflare-token"
};
test("Permanent Live version must match exact six approved GHS prices, R2 and all secrets",()=>{
 const r=attestCandidate(candidate,original,{candidate:CANDIDATE});
 assert.equal(r.ok,true);assert.equal(r.publicPricesPinned,true);
 assert.equal(r.secretsPreserved,true);
 for(const key of ["PAYSTACK_COMMERCIAL_PRICE_SHA256","PAYSTACK_LIVE_APPROVED"]){
  const modified=structuredClone(candidate);
  modified.bindings.find(x=>x.name===key).text="unsafe";
  assert.throws(()=>attestCandidate(modified,original,{candidate:CANDIDATE}),
    /PUBLIC_GHS_METADATA_UNAUTHORIZED_FLAG/);
 }
 const changed=structuredClone(candidate);
 changed.bindings.find(x=>x.name==="OBJECTS").bucket_name="other";
 assert.throws(()=>attestCandidate(changed,original,{candidate:CANDIDATE}),
   /PUBLIC_GHS_METADATA_/);
 const removed=structuredClone(candidate);
 removed.bindings=removed.bindings.filter(x=>x.name!=="PAYSTACK_WEBHOOK_SECRET");
 assert.throws(()=>attestCandidate(removed,original,{candidate:CANDIDATE}),
   /SECRET_INVENTORY_DRIFT/);
});
test("Only approved four-file source can contain public register and price guards",()=>{
 const source=readFileSync("worker/src/subscription-billing.ts","utf8");
 assert.equal(assertApprovedSourcePricing(source),true);
 const applicant=readFileSync("worker/src/applicant-onboarding.ts","utf8");
 assert.match(applicant,/sendVerification\(env,email,school,token,id\)/);
 assert.match(applicant,/if\(method==="POST"&&path==="\/api\/public\/school-registration"\)/);
});
test("Cloudflare configuration is never committed with live billing toggles enabled",()=>{
 const cfg=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
 const prepared=structuredClone(cfg);
 Object.assign(prepared.vars,{SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
  SCHOOL_ACCESS_GATE_ENABLED:"true"});
 const uploaded=buildConfig(prepared,secretInput);
 assert.equal(uploaded.vars.PAYSTACK_COMMERCIAL_PRICE_SHA256,HASH);
 assert.equal(uploaded.vars.BILLING_CHECKOUT_ENABLED,"true");
 assert.equal(uploaded.vars.PAYSTACK_COMMERCIAL_RELEASE,"public-ghs-v1");
 assert.equal(uploaded.workers_dev,false);
 assert.equal(uploaded.preview_urls,false);
 assert.equal(prepared.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.throws(()=>buildConfig(prepared,{
  ...secretInput,PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_test_fake"}),/PROTECTED_PROVIDER_SECRET_UNAVAILABLE/);
});
test("Inactive upload must have unique tag, separate from baseline and current traffic",()=>{
 assert.equal(findNewVersion([{id:CANDIDATE,annotations:{tag:"public-ghs-123-1"}}],
  "public-ghs-123-1"),CANDIDATE);
 assert.throws(()=>findNewVersion([
  {id:CANDIDATE,annotations:{tag:"public-ghs-123-1"}},
  {id:"22222222-2222-4333-8444-555555555555",annotations:{tag:"public-ghs-123-1"}}
 ],"public-ghs-123-1"),/IDENTITY_AMBIGUOUS/);
});
test("Owner release denied without provider, finance, main branch and owner identity",()=>{
 assert.equal(validateRelease(safeOwner),true);
 for(const patch of [
  {PUBLIC_GHS_PROVIDER_AUDIT_PASS:"false"},
  {PUBLIC_GHS_FINAL_FINANCE_ACCEPTANCE:"false"},
  {GITHUB_REF:"refs/heads/feature"},
  {GITHUB_ACTOR:"other"},
  {PUBLIC_GHS_CANDIDATE_VERSION:ORIGINAL}
 ])assert.throws(()=>validateRelease({...safeOwner,...patch}),/PROTECTED_OWNER/);
 assert.equal(requireOwnerUpload({...safeOwner,GITHUB_RUN_ID:"123"}),true);
});
test("Promotion rechecks source, health and health-safe webhook before changing serving version",async()=>{
 let current=ORIGINAL;
 const changes=[];
 const r=await promotePublic(safeOwner,{
  serving:async()=>current,
  deploy:async id=>{current=id;changes.push(id);},
  smoke:async()=>true,
  webhookGet:async()=>({status:405}),
  candidateAttest:async()=>({ok:true,candidate:CANDIDATE,original:ORIGINAL,
    publicPricesPinned:true})
 });
 assert.equal(r.ok,true);assert.equal(current,CANDIDATE);
 assert.deepEqual(changes,[CANDIDATE]);
});
test("Any failed postpromotion health check restores original 100 percent",async()=>{
 let current=ORIGINAL;
 await assert.rejects(promotePublic(safeOwner,{
   serving:async()=>current,
   deploy:async id=>{current=id;},
   smoke:async()=>true,
   webhookGet:async()=>({status:200}),
   candidateAttest:async()=>({ok:true,candidate:CANDIDATE,
     original:ORIGINAL,publicPricesPinned:true})
 }),/FEC_RELEASE_FAILED_ORIGINAL_100PCT_ROLLBACK_VERIFIED/);
 assert.equal(current,ORIGINAL);
});
test("Protected emergency closure preserves existing payments and refuses unrelated Workers",async()=>{
 const env={...safeOwner,PUBLIC_GHS_CLOSE_ACTION:"RESTORE_PUBLIC_GHS_ORIGINAL_PAYMENT_OFF_WORKER"};
 assert.equal(assertOwner(env),true);
 let servingVersion=CANDIDATE;
 const result=await closePublic(env,{
  serving:async()=>servingVersion,
  candidateAttest:async()=>({ok:true,candidate:CANDIDATE,
    original:ORIGINAL,publicPricesPinned:true}),
  restore:async id=>{servingVersion=id;},
  health:async()=>true
 });
 assert.equal(result.ok,true);assert.equal(servingVersion,ORIGINAL);
 assert.equal(result.paymentChanged,false);assert.equal(result.licenceChanged,false);
 let changed=false;
 await assert.rejects(closePublic(env,{
   serving:async()=>CANDIDATE,
   candidateAttest:async()=>({ok:false}),
   restore:async()=>{changed=true;},health:async()=>true
 }),/ACTIVE_VERSION_NOT_APPROVED/);
 assert.equal(changed,false);
});
