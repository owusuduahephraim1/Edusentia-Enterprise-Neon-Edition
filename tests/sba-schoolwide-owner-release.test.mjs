import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {ownerOnly,attestUnchangedBindings,buildReviewedRouteCandidate}
 from "../scripts/sba-schoolwide-owner-route-release.mjs";
const code=fs.readFileSync("scripts/sba-schoolwide-owner-route-release.mjs","utf8");
const workflow=fs.readFileSync(".github/workflows/sba-schoolwide-owner-route-release.yml","utf8");
const pages=fs.readFileSync(".github/workflows/deploy-cloudflare-app.yml","utf8");
const approved={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",
 GITHUB_RUN_ID:"1000",
 SBA_SCHOOLWIDE_RELEASE_ACTION:"AUTHORIZE_SBA_SCHOOLWIDE_ROUTE_PRODUCTION_REPAIR"
};
test("protected SBA route deployment is owner-only, main-only, manual-only",()=>{
 assert.equal(ownerOnly(approved),true);
 for(const changed of [
  {GITHUB_ACTOR:"another-person"},
  {GITHUB_TRIGGERING_ACTOR:"another-person"},
  {GITHUB_REF:"refs/heads/fix/sba"},
  {GITHUB_EVENT_NAME:"pull_request"},
  {SBA_SCHOOLWIDE_RELEASE_ACTION:""}
 ])assert.throws(()=>ownerOnly({...approved,...changed}),/SOLE_OWNER_PROTECTED/);
});
test("binding parity is strict, with original live payment, R2, email and reset switches",()=>{
 const bindings=[
  ...Object.entries({
   BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",PAYSTACK_LIVE_APPROVED:"true",
   PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
   PAYSTACK_COMMERCIAL_PRICE_SHA256:"68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a",
   PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:"true",SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:"true"
  }).map(([name,text])=>({type:"plain_text",name,text})),
  ...["PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET","DATABASE_URL",
   "SESSION_PEPPER","PROVISIONER_DATABASE_URL","RESEND_API_KEY"]
   .map(name=>({name,type:"secret_text"})),
  {type:"r2_bucket",name:"OBJECTS",bucket_name:"edusentia-enterprise-neon"}
 ];
 const prior={bindings},next={bindings:structuredClone(bindings)};
 assert.equal(attestUnchangedBindings(prior,next),true);
 for(const change of [
  b=>b.find(x=>x.name==="PAYSTACK_MODE").text="disabled",
  b=>b.find(x=>x.name==="PAYSTACK_COMMERCIAL_PRICE_SHA256").text="0".repeat(64),
  b=>b.find(x=>x.name==="DATABASE_URL").type="plain_text",
  b=>b.find(x=>x.name==="OBJECTS").bucket_name="unsafe",
  b=>b.pop()
 ]){
  const modified=structuredClone(bindings);change(modified);
  assert.throws(()=>attestUnchangedBindings(prior,{bindings:modified}),/SBA_ROUTE_OWNER_RELEASE/);
 }
});
test("production cannot overwrite any unexpected payment-enabled Cloudflare Worker",()=>{
 assert.match(code,/54c26be6-8a0d-40b1-afcd-2f749ef40d84/);
 assert.match(code,/UNREVIEWED_SERVING_WORKER_VERSION/);
 assert.match(code,/PRICING_INITIAL_|SBA_ROUTE_INITIAL_PREFLIGHT_PASSED/);
 assert.match(code,/attestUnchangedBindings\(prior,candidate\)/);
 assert.match(code,/SBA_SCHOOLWIDE_FROZEN_PAYMENT_ENABLED_CANDIDATE_READY/);
 assert.match(code,/worker\/src\/sba-scores\.ts/);
 assert.match(code,/worker\/src\/subscription-billing\.ts/);
 assert.match(code,/buildFrozenCandidate\(\)/);
 assert.match(code,/fs\.copyFileSync\(path\.join\(SOURCE,"worker\/src\/sba-scores\.ts"\)/);
 assert.match(code,/CANDIDATE_UNREVIEWED_WORKER_DIFF/);
 assert.match(code,/promoteWithRollback/);
 assert.match(code,/verifySchoolwideProtectedRoute/);
 assert.match(code,/UNIVERSAL_SBA_ENDPOINT_UNAVAILABLE_OR_UNPROTECTED/);
 assert.doesNotMatch(code,/checkout\.paystack\.com|api\.paystack\.co\/transaction\/initialize/);
});
test("workflow protects production, checks both live tenants, compiles exact candidate before dispatch",()=>{
 assert.match(workflow,/name: SBA School-wide Route Repair \(OWNER-PROTECTED\)/);
 assert.match(workflow,/environment:\s*\n\s*name: paystack-live-verification/);
 assert.match(workflow,/github\.event_name == 'workflow_dispatch'/);
 assert.match(workflow,/github\.actor == 'owusuduahephraim1'/);
 assert.match(workflow,/inputs\.confirmation == 'AUTHORIZE_SBA_SCHOOLWIDE_ROUTE_PRODUCTION_REPAIR'/);
 assert.match(workflow,/buildReviewedRouteCandidate\(\)/);
 assert.match(workflow,/SBA_UNIVERSAL_RPC_AND_PERMISSIONS_VERIFIED_ALL_READY_SCHOOLS_READ_ONLY/);
 assert.match(workflow,/SBA_TENANT_READ_DATABASE_URL:.*secrets.NEON_DATABASE_URL/);
 assert.match(workflow,/SBA_ACTIVE_TENANT_REQUIRES_SEPARATE_SCHEMA_REVIEW/);
 assert.match(workflow,/sba-schoolwide-readonly-tenant-url.mjs/);
 assert.match(workflow,/current_user='edusentia_runtime'/);
 assert.match(workflow,/transaction_read_only/);
 assert.doesNotMatch(workflow,/const u=new URL\(process.env.OWNER_DATABASE_URL\)/);
 assert.doesNotMatch(workflow,/SBA_UNIVERSAL_RPC_AND_PERMISSIONS_VERIFIED_NIS_FEC_READ_ONLY/);
 assert.match(workflow,/SBA_ROUTE_INITIAL_SCHEMA_PASSED=true/);
 assert.match(workflow,/SBA_ROUTE_PRODUCTION_RELEASE_SUCCEEDED/);
 assert.match(pages,/"SBA School-wide Route Repair \(OWNER-PROTECTED\)"/);
});
