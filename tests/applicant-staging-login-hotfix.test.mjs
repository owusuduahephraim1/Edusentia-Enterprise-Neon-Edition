import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  HOTFIX_ACTION,READY_SQL,assertHotfixScope,preflight,prepare,verify,rollback
} from "../scripts/applicant-staging-login-hotfix.mjs";
const OLD="11111111-1111-4111-8111-111111111111";
const NEW="22222222-2222-4222-8222-222222222222";
const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const CFG="worker/.wrangler.applicant-login-hotfix.jsonc";
const env={
  GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  GITHUB_REF:"refs/heads/main",GITHUB_REF_NAME:"main",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_ACTOR:"owusuduahephraim1",
  GITHUB_RUN_ID:"12345678",GITHUB_SHA:"a".repeat(40),
  APPLICANT_LOGIN_FIX_ACTION:HOTFIX_ACTION,
  TEACHER_STAGING_EXPECTED_HOST:HOST,CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
  CLOUDFLARE_API_TOKEN:"synthetic-long-cloudflare-test-token",
  TEACHER_STAGING_WORKER_NEON_URL:"postgresql://edusentia_worker_login:synthetic@"+HOST+"/edusentia?sslmode=require",
  TEACHER_STAGING_ADMIN_NEON_URL:"postgresql://edusentia_qa_auditor:synthetic@"+HOST+"/edusentia?sslmode=require",
  TEACHER_STAGING_SESSION_PEPPER:"synthetic-32-character-length-only-qa",
  TEACHER_STAGING_RESEND_API_KEY:"re_synthetic_qa_key_not_a_real_key",
  RUNNER_TEMP:"/tmp"
};
const workerAttest=(id=OLD)=>({versionId:id,stagingOnly:true,
  qaSecretAndSenderPresent:true,oneServingVersion:true});
const fakeHealth=async()=>new Response(JSON.stringify({database:true,storage:true}),{status:200});
test("strict owner-only staging scope cannot be reused for production or real email",()=>{
  assert.equal(assertHotfixScope(env),true);
  for(const altered of [{GITHUB_ACTOR:"somebody"},{GITHUB_REF_NAME:"production"},
    {GITHUB_EVENT_NAME:"pull_request"},{APPLICANT_LOGIN_FIX_ACTION:"SEND_ONE_QA_VERIFICATION"},
    {TEACHER_STAGING_EXPECTED_HOST:"ep-real-production.example.com"}]){
    assert.throws(()=>assertHotfixScope({...env,...altered}));
  }
  assert.match(READY_SQL,/current_setting\('neon.branch_id'/);
  assert.match(READY_SQL,/to_jsonb\(tc\)->>'public_school_code'/);
  assert.match(READY_SQL,/verified_at is not null/);
  assert.doesNotMatch(READY_SQL,/\b(update|insert|delete|truncate)\b/i);
});
test("locked staging baseline preserves single existing verified applicant and protected bindings",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"applicant-hotfix-"));
  try{
    const e={...env,RUNNER_TEMP:root};
    assert.equal(await preflight(e,{attest:async()=>workerAttest(),query:()=> "READY"}),true);
    const rec=JSON.parse(fs.readFileSync(path.join(root,"applicant-login-hotfix-before.json"),"utf8"));
    assert.equal(rec.servingVersionId,OLD);
    assert.equal(rec.repo,env.GITHUB_REPOSITORY);
    await assert.rejects(preflight(e,{attest:async()=>workerAttest(),query:()=> "BLOCKED"}));
    assert.equal(prepare(e),true);
    const cfg=JSON.parse(fs.readFileSync(CFG,"utf8"));
    const secret=JSON.parse(fs.readFileSync(path.join(root,"applicant-login-hotfix-secrets.json"),"utf8"));
    assert.equal(cfg.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
    assert.equal(cfg.env.staging.vars.PAYSTACK_MODE,"disabled");
    assert.equal(cfg.env.staging.vars.BILLING_CHECKOUT_ENABLED,"false");
    assert.equal(cfg.env.staging.r2_buckets[0].bucket_name,"edusentia-teacher-library-staging");
    assert.equal(secret.RESEND_API_KEY,e.TEACHER_STAGING_RESEND_API_KEY);
    assert.equal(secret.DATABASE_URL,e.TEACHER_STAGING_WORKER_NEON_URL);
    assert.equal(secret.APPLICANT_QA_REGISTRATION_SECRET.length,64);
    assert.equal(await verify(e,{attest:async()=>workerAttest(NEW),query:()=> "READY",
      fetcher:fakeHealth}),true);
    await assert.rejects(verify(e,{attest:async()=>workerAttest(OLD),query:()=> "READY",
      fetcher:fakeHealth}),/QA_LOGIN_RELEASE_VERSION_UNCHANGED/);
    assert.equal(await rollback(e,{deploy:()=>({status:0}),check:async()=>true}),true);
    assert.equal(JSON.parse(fs.readFileSync(CFG,"utf8")).env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"false");
  }finally{
    fs.rmSync(root,{recursive:true,force:true});
    fs.rmSync(CFG,{force:true});
  }
});
test("release workflow has a protected staging-only, no-email action and fail-closed rollback",()=>{
  const y=fs.readFileSync(".github/workflows/applicant-staging-login-hotfix.yml","utf8");
  assert.match(y,/environment: teacher-library-staging/);
  assert.match(y,/DEPLOY_STAGING_APPLICANT_LOGIN_FIX/);
  assert.match(y,/github\.actor == 'owusuduahephraim1'/);
  assert.match(y,/--env staging/);
  assert.match(y,/--secrets-file/);
  assert.match(y,/applicant-staging-login-hotfix.mjs preflight/);
  assert.match(y,/applicant-staging-login-hotfix.mjs rollback/);
  assert.doesNotMatch(y,/SEND_ONE_QA_VERIFICATION|api\/public\/school-registration|--env production|PAYSTACK_SECRET_KEY/);
});
