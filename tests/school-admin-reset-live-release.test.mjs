import test from "node:test";
import assert from "node:assert/strict";
import {HASH} from "../scripts/public-ghs-candidate-metadata.mjs";
import {ownerOnly,validateOriginal,compareResetMetadata,
 buildCandidateConfig} from "../scripts/school-admin-reset-live-release.mjs";

const owner={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 SCHOOL_ADMIN_RESET_RELEASE_ACTION:"AUTHORIZE_SCHOOL_ADMIN_PASSWORD_RESET_PRODUCTION",
 GITHUB_RUN_ID:"12345",SCHOOL_ADMIN_RESET_PREFLIGHT_PASSED:"true",
 SCHOOL_ADMIN_RESET_MIGRATION_PASSED:"true",
 PAYSTACK_LIVE_PILOT_SECRET_KEY:"sk_live_SYNTHETICNOTREAL12",
 PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET:"whsec_SYNTHETICNOTREAL12"
};
const plain=(name,text)=>({name,type:"plain_text",text});
const secret=name=>({name,type:"secret_text"});
const before={bindings:[
 plain("PAYSTACK_MODE","live"),
 plain("BILLING_CHECKOUT_ENABLED","true"),
 plain("PAYSTACK_LIVE_APPROVED","true"),
 plain("PAYSTACK_COMMERCIAL_RELEASE","public-ghs-v1"),
 plain("PAYSTACK_COMMERCIAL_PRICE_SHA256",HASH),
 plain("PLATFORM_EMAIL_NOTIFICATIONS_ENABLED","true"),
 ...["DATABASE_URL","PROVISIONER_DATABASE_URL","SESSION_PEPPER",
   "RESEND_API_KEY","EMAIL_FROM","PAYSTACK_SECRET_KEY",
   "PAYSTACK_WEBHOOK_SECRET"].map(secret),
 plain("OTHER_LIVE_FEATURE","preserved")
]};
test("Only real owner with exact dispatch phrase can release",()=>{
 assert.equal(ownerOnly(owner),true);
 for(const [key,value] of [
  ["GITHUB_ACTOR","attacker"],
  ["GITHUB_REF","refs/heads/feature/unsafe"],
  ["GITHUB_EVENT_NAME","push"],
  ["SCHOOL_ADMIN_RESET_RELEASE_ACTION","yes"],
  ["SCHOOL_ADMIN_RESET_MIGRATION_PASSED","false"]
 ]){
  if(key==="SCHOOL_ADMIN_RESET_MIGRATION_PASSED")continue;
  assert.throws(()=>ownerOnly({...owner,[key]:value}));
 }
});
test("Serving baseline must already have true platform email and commercial flags",()=>{
 assert(validateOriginal(before) instanceof Map);
 assert.throws(()=>validateOriginal({bindings:before.bindings.map(v=>
  v.name==="PAYSTACK_MODE"?{...v,text:"disabled"}:v)}));
 assert.throws(()=>validateOriginal({bindings:before.bindings.map(v=>
  v.name==="PLATFORM_EMAIL_NOTIFICATIONS_ENABLED"?{...v,text:"false"}:v)}));
 assert.throws(()=>validateOriginal({bindings:before.bindings.filter(v=>
  v.name!=="PAYSTACK_WEBHOOK_SECRET")}));
});
test("Candidate may add ONLY reset flag and preserve every old binding",()=>{
 const candidate={bindings:[...before.bindings,
  plain("SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED","true")]};
 const report=compareResetMetadata(before,candidate);
 assert.equal(report.onlyResetFlagChanged,true);
 assert.throws(()=>compareResetMetadata(before,{bindings:[
  ...candidate.bindings,plain("NEW_UNAPPROVED_RESOURCE","bad")]}));
 assert.throws(()=>compareResetMetadata(before,{bindings:candidate.bindings.map(v=>
  v.name==="EMAIL_FROM"?{...v,type:"plain_text",text:"fake"}:v)}));
 assert.throws(()=>compareResetMetadata(before,{bindings:candidate.bindings.map(v=>
  v.name==="BILLING_CHECKOUT_ENABLED"?{...v,text:"false"}:v)}));
});
test("Follow-up owner release preserves an already-enabled school reset flag",()=>{
 const serving={bindings:[...before.bindings,
  plain("SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED","true")]};
 const candidate={bindings:serving.bindings.map(b=>({...b}))};
 const result=compareResetMetadata(serving,candidate);
 assert.equal(result.repeatOwnerProtectedRelease,true);
 assert.equal(result.onlyResetFlagChanged,false);
 assert.equal(result.secretAndCommercialBindingsPreserved,true);
 assert.throws(()=>validateOriginal({bindings:serving.bindings.map(b=>
  b.name==="SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED"?{...b,text:"enabled"}:b)}));
 assert.throws(()=>compareResetMetadata(serving,{bindings:
  candidate.bindings.filter(b=>b.name!=="SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED")}));
 assert.throws(()=>compareResetMetadata(serving,{bindings:candidate.bindings.map(b=>
  b.name==="RESEND_API_KEY"?{...b,type:"plain_text",text:"leak"}:b)}));
 assert.throws(()=>compareResetMetadata(serving,{bindings:candidate.bindings.map(b=>
  b.name==="PAYSTACK_LIVE_APPROVED"?{...b,text:"false"}:b)}));
});
test("New production release cannot silently disable the existing commerce/email",()=>{
 const cfg={
  name:"edusentia-enterprise-neon-api",
  vars:{
   BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
   PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
   PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
   PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
   SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
   PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:"false",
   SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:"false"
  },
  r2_buckets:[{binding:"OBJECTS",bucket_name:"edusentia-enterprise-neon"}],
  triggers:{crons:["*/5 * * * *","0 2 * * *"]}
 };
 const candidate=buildCandidateConfig(cfg,owner);
 for(const key of ["BILLING_CHECKOUT_ENABLED","PAYSTACK_LIVE_APPROVED",
   "PLATFORM_EMAIL_NOTIFICATIONS_ENABLED","SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED"])
  assert.equal(candidate.vars[key],"true",key);
 assert.equal(candidate.vars.PAYSTACK_MODE,"live");
 assert.equal(candidate.vars.PAYSTACK_COMMERCIAL_PRICE_SHA256,HASH);
 assert.equal(candidate.workers_dev,false);
 assert.equal(candidate.preview_urls,false);
 assert.throws(()=>buildCandidateConfig(cfg,{...owner,
  SCHOOL_ADMIN_RESET_MIGRATION_PASSED:"false"}));
});
