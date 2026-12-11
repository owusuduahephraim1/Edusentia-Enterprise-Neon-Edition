import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
 QA_HOST,QA_BRANCH,QA_READ_ONLY_SQL,assertOwnerScope,
 assertQaConnections,assertSafeDatabaseResult,run
} from "../scripts/applicant-staging-owner-readiness.mjs";

const connection=(role,host=QA_HOST)=>"postgresql://"+role+":synthetic-only@"+host+"/edusentia?sslmode=require";
const context=()=>({
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_REF:"refs/heads/main",GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_EVENT_NAME:"workflow_dispatch",APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"synthetic-staging-token-never-live",
 TEACHER_STAGING_EXPECTED_HOST:QA_HOST,
 TEACHER_STAGING_WORKER_NEON_URL:connection("edusentia_worker_login"),
 TEACHER_STAGING_ADMIN_NEON_URL:connection("edusentia_qa_auditor")
});

test("only explicit owner dispatch from main may inspect protected staging",()=>{
 assert.equal(assertOwnerScope(context()),true);
 for(const [field,value] of [
  ["GITHUB_ACTOR","other"],["GITHUB_REF","refs/heads/something-else"],
  ["GITHUB_EVENT_NAME","pull_request"],["APPLICANT_QA_ACTION","SEND_EMAIL"],
  ["CLOUDFLARE_API_TOKEN",""],["CLOUDFLARE_ACCOUNT_ID","bad"]
 ]){
  assert.throws(()=>assertOwnerScope({...context(),[field]:value}),/PREFLIGHT_REFUSED/);
 }
});
test("qa master and Worker must be separate approved roles on independent synthetic host",()=>{
 assert.equal(assertQaConnections(context()).qaBranch,QA_BRANCH);
 for(const changed of [
  {TEACHER_STAGING_EXPECTED_HOST:"ep-prod.invalid"},
  {TEACHER_STAGING_ADMIN_NEON_URL:connection("edusentia_qa_auditor","ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech")},
  {TEACHER_STAGING_ADMIN_NEON_URL:connection("edusentia_runtime")},
  {TEACHER_STAGING_WORKER_NEON_URL:connection("edusentia_qa_auditor")},
  {TEACHER_STAGING_ADMIN_NEON_URL:"postgresql://edusentia_qa_auditor:synthetic-only@"+QA_HOST+"/edusentia?sslmode=disable"}
 ])assert.throws(()=>assertQaConnections({...context(),...changed}),/PREFLIGHT_REFUSED/);
});
test("read-only database attestation pins QA branch and empty applicant baseline",()=>{
 assert.match(QA_READ_ONLY_SQL,/current_setting\('neon\.branch_id',true\)/);
 assert.ok(QA_READ_ONLY_SQL.includes(QA_BRANCH));
 assert.match(QA_READ_ONLY_SQL,/registration_applicant_accounts\)=0/);
 assert.match(QA_READ_ONLY_SQL,/school_registrations\)=0/);
 assert.match(QA_READ_ONLY_SQL,/0025j_registration_applicant_identity/);
 assert.equal(assertSafeDatabaseResult("READY\n"),true);
 for(const response of ["BLOCKED","",undefined,"READY\nBLOCKED"]){
  assert.throws(()=>assertSafeDatabaseResult(response),/PREFLIGHT_REFUSED/);
 }
});
test("preflight collects only safe metadata and does not perform email, deployment, or writes",async()=>{
 let auditCalled=0,sqlCalled=0;
 const evidence=await run(context(),{
  silent:true,
  auditStaging:async ({env})=>{
   auditCalled++;
   assert.equal(env.EDUSENTIA_LAUNCH_QA_ACTION,"AUDIT_BOTH_READ_ONLY");
   return {outcome:"STAGING_BINDING_AUDIT_PASSED",
    applicantActivationDisabled:true,productionPaymentDisabled:true,madeProviderWrites:false};
  },
  readDatabase:(auditor)=>{
   sqlCalled++;
   assert.equal(auditor.hostname,QA_HOST);
   return "READY";
  }
 });
 assert.equal(auditCalled,1);assert.equal(sqlCalled,1);
 assert.equal(evidence.ok,true);
 assert.equal(evidence.realEmailTestPerformed,false);
 assert.equal(evidence.productionActivationAuthorized,false);
 assert.equal(evidence.cloudflareOrNeonWrites,false);
});
test("fails closed before SQL if staging metadata or protection differs",async()=>{
 let sqlCalled=false;
 await assert.rejects(run(context(),{
  silent:true,
  auditStaging:async()=>({outcome:"STAGING_BINDING_AUDIT_PASSED",applicantActivationDisabled:false,productionPaymentDisabled:true,madeProviderWrites:false}),
  readDatabase:()=>{sqlCalled=true;return "READY";}
 }),/PREFLIGHT_REFUSED/);
 assert.equal(sqlCalled,false);
});
test("owner workflow has no user-controlled URL or external state-changing command",()=>{
 const path=".github/workflows/applicant-staging-owner-readiness.yml";
 const yaml=fs.readFileSync(path,"utf8");
 assert.match(yaml,/workflow_dispatch:/);
 assert.match(yaml,/environment:\s*teacher-library-staging/);
 assert.match(yaml,/permissions:\s*\n\s*contents:\s*read/);
 assert.match(yaml,/READ_ONLY_APPLICANT_STAGING/);
 assert.match(yaml,/node scripts\/applicant-staging-owner-readiness\.mjs/);
 assert.doesNotMatch(yaml,/(wrangler (deploy|secret put|versions deploy)|curl .*--request POST|api\.resend\.com\/emails)/i);
 assert.doesNotMatch(yaml,/PAYSTACK_SECRET_KEY|NEON_PRODUCTION_MASTER_URL|PRODUCTION_DATABASE_URL/);
});
test("unrelated staging workflow source changes cannot trigger a GitHub Pages publication",()=>{
 const y=fs.readFileSync(".github/workflows/deploy-pages.yml","utf8");
 assert.match(y,/push:\s*\{branches:\s*\[main\],\s*paths:\s*\["frontend\/\*\*"\]\}/);
 const cloud=fs.readFileSync(".github/workflows/deploy-cloudflare-app.yml","utf8");
 assert.match(cloud,/push:\s*\n\s*branches:\s*\[main\]\s*\n\s*paths:/);
});
