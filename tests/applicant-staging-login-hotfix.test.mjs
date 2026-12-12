import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  HOTFIX_ACTION,READY_SQL,assertHotfixScope,preflight,prepare,
  verify,rollback,wranglerDeployedVersion,deployStagingVersion,
  pollExactStagingVersion,attestServingStagingState
} from "../scripts/applicant-staging-login-hotfix.mjs";

const OLD="11111111-1111-4111-8111-111111111111";
const NEW="22222222-2222-4222-8222-222222222222";
const RESTORED="33333333-3333-4333-8333-333333333333";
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
const workerState=(id=OLD,mode="enabled")=>({versionId:id,mode,
  qaSecretAndSenderPresent:true,oneServingVersion:true,stagingOnly:true});
const fakeHealth=async()=>new Response(JSON.stringify({database:true,storage:true}),{status:200});
const fakeRunner=id=>()=>({status:0,stdout:"Uploaded staging Worker\nCurrent Version ID: "+id+"\n",stderr:"secret value must never be logged"});
const buildBindings=mode=>{
  const secrets=["DATABASE_URL","SESSION_PEPPER","RESEND_API_KEY","TURNSTILE_SECRET","APPLICANT_QA_REGISTRATION_SECRET"];
  const plain={
    EMAIL_FROM:"Edusentia <no-reply@notify.edusentia.com>",
    APP_ORIGIN:"https://edusentia-library-staging.pages.dev",
    APPLICANT_SETUP_URL:"https://edusentia-library-staging.pages.dev/applicant-setup.html",
    SCHOOL_APPLICANT_LOGIN_ENABLED:mode==="enabled"?"true":"false",
    APPLICANT_QA_OWNER_INBOX:"info@edusentia.com",
    SCHOOL_ACCESS_GATE_ENABLED:"true",TURNSTILE_TEST_MODE:"true",
    PAYSTACK_MODE:"disabled",BILLING_CHECKOUT_ENABLED:"false",
    PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
    PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false"
  };
  return [
    ...secrets.map(name=>({name,type:"secret_text"})),
    ...Object.entries(plain).map(([name,text])=>({name,type:"plain_text",text})),
    {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-teacher-library-staging"}
  ];
};
function fakeCloudflare(id,mode,{split=false,wrongMode=false}={}){
  let count=0;
  return async url=>{
    count++;
    if(url.includes("/deployments")){
      return new Response(JSON.stringify({success:true,result:[{
        id:"44444444-4444-4444-8444-444444444444",
        created_on:"2026-12-12T10:00:00Z",
        versions:split?[
          {version_id:id,percentage:90},
          {version_id:id===OLD?NEW:OLD,percentage:10}
        ]:[{version_id:id,percentage:100}]
      }]}),{status:200});
    }
    if(url.includes("/versions/")){
      const bindings=buildBindings(mode);
      if(wrongMode)bindings.find(x=>x.name==="SCHOOL_APPLICANT_LOGIN_ENABLED").text="unsafe";
      return new Response(JSON.stringify({success:true,result:{
        id,resources:{bindings}
      }}),{status:200});
    }
    throw Error("unexpected Cloudflare url");
  };
}
test("owner-only staging scope never authorizes production, commercial billing or an email",()=>{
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
test("safe staging-enabled and safe staging-disabled versions are both strictly inspected",async()=>{
  for(const mode of ["enabled","disabled"]){
    const result=await attestServingStagingState(env,{
      fetcher:fakeCloudflare(OLD,mode)});
    assert.equal(result.versionId,OLD);
    assert.equal(result.mode,mode);
    assert.equal(result.qaSecretAndSenderPresent,true);
    assert.equal(result.stagingOnly,true);
  }
  await assert.rejects(attestServingStagingState(env,{
    fetcher:fakeCloudflare(OLD,"enabled",{split:true})}),
    /QA_LOGIN_DEPLOYMENTS_NOT_SINGLE_VERSION/);
  await assert.rejects(attestServingStagingState(env,{
    fetcher:fakeCloudflare(OLD,"enabled",{wrongMode:true})}));
});
test("Wrangler version parser only accepts a successful upload with one exact UUID",()=>{
  assert.equal(wranglerDeployedVersion(fakeRunner(NEW)()),NEW);
  assert.throws(()=>wranglerDeployedVersion({status:1,stdout:"Current Version ID: "+NEW}),
    /QA_LOGIN_STAGING_DEPLOY_FAILED/);
  assert.throws(()=>wranglerDeployedVersion({status:0,stdout:"Uploaded but no version ID"}),
    /QA_LOGIN_WRANGLER_VERSION_UNAVAILABLE/);
  assert.throws(()=>wranglerDeployedVersion({status:0,stdout:
    "Current Version ID: "+NEW+"\nCurrent Version ID: "+RESTORED}),
    /QA_LOGIN_WRANGLER_VERSION_UNAVAILABLE/);
});
test("stale Cloudflare deployment metadata is retried, not immediately rolled back",async()=>{
  const observed=[];
  let n=0;
  const result=await pollExactStagingVersion(env,NEW,"enabled",{
    attempts:5,sleep:async delay=>{assert.equal(delay,3000);},
    attest:async()=>{
      n++;observed.push(n);
      if(n===2)throw Error("QA_LOGIN_CLOUDFLARE_HTTP_404");
      return workerState(n>=4?NEW:OLD);
    }
  });
  assert.equal(result.versionId,NEW);
  assert.deepEqual(observed,[1,2,3,4]);
  await assert.rejects(pollExactStagingVersion(env,NEW,"enabled",{
    attempts:2,sleep:async()=>{},attest:async()=>workerState(OLD)
  }),/QA_LOGIN_EXPECTED_VERSION_NOT_SERVING/);
  await assert.rejects(pollExactStagingVersion(env,NEW,"enabled",{
    attempts:1,attest:async()=>workerState(NEW,"disabled")
  }),/QA_LOGIN_EXPECTED_VERSION_BINDINGS_UNSAFE/);
  await assert.rejects(pollExactStagingVersion(env,NEW,"enabled",{
    attempts:1,attest:async()=>{throw Error("QA_BINDING_MISMATCH");}
  }),/QA_BINDING_MISMATCH/);
});
test("protected staging hotfix deploy, verify and rollback attest exact Wrangler version",async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"applicant-hotfix-"));
  try{
    const e={...env,RUNNER_TEMP:root};
    // Run #3 could leave a safe disabled fallback. Preflight must be able
    // to recover this state without creating new applicants or credentials.
    assert.equal(await preflight(e,{attest:async()=>workerState(OLD,"disabled"),
      query:()=> "READY"}),true);
    const rec=JSON.parse(fs.readFileSync(path.join(root,"applicant-login-hotfix-before.json"),"utf8"));
    assert.equal(rec.servingVersionId,OLD);
    assert.equal(rec.servingMode,"disabled");
    await assert.rejects(preflight(e,{attest:async()=>workerState(OLD,"disabled"),
      query:()=> "BLOCKED"}),/QA_LOGIN_RELEASE_APPLICANT_NOT_VERIFIED/);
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
    const version=deployStagingVersion(e,{runner:fakeRunner(NEW)});
    assert.equal(version,NEW);
    const recorded=JSON.parse(fs.readFileSync(path.join(root,"applicant-login-hotfix-deployed.json"),"utf8"));
    assert.equal(recorded.versionId,NEW);
    assert.equal(recorded.mode,"enabled");
    const poll=async(_env,id,mode)=>{
      assert.equal(id,NEW);assert.equal(mode,"enabled");
      return workerState(NEW);
    };
    assert.equal(await verify(e,{poll,query:()=>"READY",fetcher:fakeHealth}),true);
    await assert.rejects(verify(e,{poll,query:()=>"BLOCKED",fetcher:fakeHealth}),
      /QA_LOGIN_RELEASE_APPLICANT_CHANGED/);
    const rollbackId=await rollback(e,{
      deploy:(local,options)=>deployStagingVersion(local,{enabled:false,runner:fakeRunner(RESTORED)}),
      poll:async(_env,id,mode)=>{
        assert.equal(id,RESTORED);assert.equal(mode,"disabled");
        return workerState(RESTORED,"disabled");
      }
    });
    assert.equal(rollbackId,true);
    assert.equal(JSON.parse(fs.readFileSync(CFG,"utf8")).env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"false");
    assert.equal(JSON.parse(fs.readFileSync(path.join(root,"applicant-login-hotfix-rollback.json"),"utf8")).versionId,RESTORED);
  }finally{
    fs.rmSync(root,{recursive:true,force:true});
    fs.rmSync(CFG,{force:true});
  }
});
test("workflow deploy is guarded, records exact version, cleans sensitive files and never sends emails",()=>{
  const y=fs.readFileSync(".github/workflows/applicant-staging-login-hotfix.yml","utf8");
  assert.match(y,/environment: teacher-library-staging/);
  assert.match(y,/DEPLOY_STAGING_APPLICANT_LOGIN_FIX/);
  assert.match(y,/github\.actor == 'owusuduahephraim1'/);
  assert.match(y,/applicant-staging-login-hotfix\.mjs deploy/);
  assert.match(y,/applicant-staging-login-hotfix\.mjs preflight/);
  assert.match(y,/applicant-staging-login-hotfix\.mjs rollback/);
  assert.match(y,/applicant-login-hotfix-deployed\.json/);
  assert.match(y,/applicant-login-hotfix-rollback\.json/);
  assert.doesNotMatch(y,/SEND_ONE_QA_VERIFICATION|api\/public\/school-registration|--env production|PAYSTACK_SECRET_KEY/);
  const source=fs.readFileSync("scripts/applicant-staging-login-hotfix.mjs","utf8");
  assert.match(source,/wranglerDeployedVersion/);
  assert.match(source,/pollExactStagingVersion/);
  assert.match(source,/inspectFreshSafeBaseline/);
  assert.match(source,/verifyBindings/);
});
