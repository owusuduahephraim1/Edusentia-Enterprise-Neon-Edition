import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {QUERY,classify,assertScope} from "../scripts/applicant-staging-redemption-audit.mjs";
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_REF:"refs/heads/main",GITHUB_REF_NAME:"main",
 GITHUB_ACTOR:"owusuduahephraim1",GITHUB_EVENT_NAME:"workflow_dispatch",
 APPLICANT_REDEMPTION_ACTION:"CHECK_QA_REDEMPTION_READ_ONLY",
 CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"synthetic-no-privilege-token",
 TEACHER_STAGING_EXPECTED_HOST:"ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech",
 TEACHER_STAGING_WORKER_NEON_URL:"postgresql://edusentia_worker_login:synthetic@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require",
 TEACHER_STAGING_ADMIN_NEON_URL:"postgresql://edusentia_qa_auditor:synthetic@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require"
};
test("only the owner and protected QA master can run the redemption audit",()=>{
 assert.equal(assertScope(env),true);
 for(const override of [
  {GITHUB_REF:"refs/heads/feature"}, {GITHUB_ACTOR:"unknown"},
  {APPLICANT_REDEMPTION_ACTION:"SEND_ONE_QA_VERIFICATION"},
  {TEACHER_STAGING_ADMIN_NEON_URL:env.TEACHER_STAGING_WORKER_NEON_URL}
 ])assert.throws(()=>assertScope({...env,...override}));
});
test("password verified and actual QA session is required for acceptance",()=>{
 const ready=classify("VERIFIED_SIGNED_IN");
 assert.equal(ready.accepted,true);
 assert.equal(ready.passwordCreated,true);
 assert.equal(ready.applicantLoginVerified,true);
 assert.equal(ready.noTenantProvisioned,true);
 for(const phase of ["EMAIL_VERIFICATION_PENDING","PASSWORD_CREATED_LOGIN_PENDING"]){
   const result=classify(phase);
   assert.equal(result.accepted,false);
 }
 for(const invalid of ["INVALID_SCOPE","UNEXPECTED_TENANT","NOT_FOUND","BLOCKED",""]){
   assert.throws(()=>classify(invalid),/REFUSED/);
 }
});
test("database audit inspects consumed single-use token and prohibits a school tenant",()=>{
 assert.match(QUERY,/neon\.branch_id/);
 assert.match(QUERY,/verification_token_hash is null/);
 assert.match(QUERY,/verification_expires_at is null/);
 assert.match(QUERY,/session_token_hash is not null/);
 assert.match(QUERY,/session_expires_at>now\(\)/);
 assert.match(QUERY,/platform.tenant_control/);
 assert.doesNotMatch(QUERY,/\b(insert|update|delete|truncate|drop|alter)\b/i);
});
test("read-only release gate never fetches email contents or deploys",()=>{
 const source=fs.readFileSync("scripts/applicant-staging-redemption-audit.mjs","utf8");
 const yaml=fs.readFileSync(".github/workflows/applicant-staging-redemption-audit.yml","utf8");
 assert.match(yaml,/environment: teacher-library-staging/);
 assert.match(yaml,/CHECK_QA_REDEMPTION_READ_ONLY/);
 assert.doesNotMatch(yaml,/wrangler deploy|SEND_ONE_QA_VERIFICATION|PAYSTACK_SECRET_KEY|NEON_PRODUCTION_MASTER_URL/);
 assert.doesNotMatch(source,/\.password_hash\s*as|select\s+\*|api\.resend\.com/);
});
