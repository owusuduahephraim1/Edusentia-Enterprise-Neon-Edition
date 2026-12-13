import test from "node:test";
import assert from "node:assert/strict";
import {ownerOnly,pinnedServingVersion,liveConfig}
  from "../scripts/report-approval-owner-worker-release.mjs";
const owner={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_TRIGGERING_ACTOR:"owusuduahephraim1",
 GITHUB_REF:"refs/heads/main",
 GITHUB_EVENT_NAME:"workflow_dispatch",
 GITHUB_RUN_ID:"1234567",
 REPORT_APPROVAL_RELEASE_ACTION:"AUTHORIZE_OPTIONAL_REPORT_APPROVAL_RELEASE"
};
test("only the repository owner may dispatch the exact production action from main",()=>{
 assert.equal(ownerOnly(owner),true);
 for(const [key,value] of [
   ["GITHUB_ACTOR","stranger"],
   ["GITHUB_TRIGGERING_ACTOR","another"],
   ["GITHUB_REF","refs/heads/feature"],
   ["GITHUB_EVENT_NAME","pull_request"],
   ["REPORT_APPROVAL_RELEASE_ACTION","WRONG"]
 ]) assert.throws(()=>ownerOnly({...owner,[key]:value}),/EXPLICIT_OWNER_DISPATCH_REQUIRED/);
});
test("current 100 percent serving Worker must be exact last owner-approved school reset release",()=>{
 const id="00000000-0000-4000-8000-000000000010";
 assert.equal(pinnedServingVersion({versions:[{id,annotations:{tag:"school-admin-reset-49049412468-1"}}]},id),id);
 assert.throws(()=>pinnedServingVersion({versions:[{id,annotations:{tag:"school-admin-reset-49049412468-1"}}]},"00000000-0000-4000-8000-000000000011"),/LAST_OWNER_APPROVED_RESET_VERSION_NOT_SERVING/);
 assert.throws(()=>pinnedServingVersion({versions:[{id,annotations:{tag:"unauthorized"}}]},id),/LAST_OWNER_APPROVED_RESET_VERSION_NOT_SERVING/);
});
test("production build remains unavailable unless exact live preflight and schema migration passed",()=>{
 assert.throws(()=>liveConfig({vars:{BILLING_CHECKOUT_ENABLED:"false",PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:"false"}},owner),/FROZEN_CANDIDATE_OR_MIGRATION_NOT_VERIFIED/);
});
