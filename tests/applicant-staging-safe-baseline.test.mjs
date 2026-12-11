import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  assertScope,inspectSafeBaseline,historicalVersionIds,findBaseline,
  ensureBaseline,restoreBaseline
} from "../scripts/applicant-staging-safe-baseline.mjs";

const WORKER="edusentia-enterprise-neon-api-staging";
const HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
const ORIGIN="https://edusentia-library-staging.pages.dev";
const NEW="c9d9ddb0-ec02-4fc5-96e1-d707e37fe16c";
const OLD="a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const binding=(name,text)=>({name,type:"plain_text",text});
const secrets=["DATABASE_URL","RESEND_API_KEY","TURNSTILE_SECRET","SESSION_PEPPER"];
function version(id,{active=false,wrongR2=false,missingResend=false}={}){
  return {id,resources:{bindings:[
    ...secrets.filter(name=>!(missingResend&&name==="RESEND_API_KEY"))
      .map(name=>({name,type:"secret_text"})),
    {name:"OBJECTS",type:"r2_bucket",
      bucket_name:wrongR2?"edusentia-enterprise-neon":"edusentia-teacher-library-staging"},
    binding("APP_ORIGIN",ORIGIN),
    binding("APPLICANT_SETUP_URL",ORIGIN+"/applicant-setup.html"),
    binding("SCHOOL_ACCESS_GATE_ENABLED","true"),
    binding("BILLING_CHECKOUT_ENABLED","false"),
    binding("PAYSTACK_MODE","disabled"),
    binding("PAYSTACK_LIVE_APPROVED","false"),
    binding("TURNSTILE_TEST_MODE","true"),
    binding("SCHOOL_APPLICANT_LOGIN_ENABLED",active?"true":"false"),
    binding("EMAIL_FROM","Edusentia <no-reply@notify.edusentia.com>")
  ]}};
}
const env={
  GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
  GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",
  GITHUB_REF_NAME:"main",GITHUB_ACTOR:"owusuduahephraim1",GITHUB_RUN_ID:"123456789",
  REAL_APPLICANT_QA_ACTION:"SEND_ONE_QA_VERIFICATION",
  CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),
  CLOUDFLARE_API_TOKEN:"synthetic-token-only-this-is-a-test",
  TEACHER_STAGING_EXPECTED_HOST:HOST,
  TEACHER_STAGING_WORKER_NEON_URL:
    "postgresql://edusentia_worker_login:synthetic@"+HOST+"/edusentia?sslmode=require",
  TEACHER_STAGING_ADMIN_NEON_URL:
    "postgresql://edusentia_qa_auditor:synthetic@"+HOST+"/edusentia?sslmode=require",
  RUNNER_TEMP:"/tmp"
};
function deployment(id,index=0){
  return {id:"deployment-"+id,created_on:index===0?"2026-12-11T22:40:00.000Z":"2026-12-11T21:20:00.000Z",
    versions:[{version_id:id,percentage:100}]};
}
function fakeCloudflare({badOld=false,unsafeCurrent=true}={}){
  let current=NEW;
  const fetcher=async (url,options)=>{
    assert.ok(url.includes("/workers/scripts/"+WORKER+"/"));
    assert.equal(options.method,"GET");
    if(url.endsWith("/deployments")){
      const history=[deployment(current,0),deployment(current===OLD?NEW:OLD,1)];
      return new Response(JSON.stringify({success:true,result:history}),{status:200});
    }
    if(url.endsWith("/versions/"+NEW)){
      return new Response(JSON.stringify({success:true,result:version(NEW,{
        active:unsafeCurrent,missingResend:unsafeCurrent
      })}),{status:200});
    }
    if(url.endsWith("/versions/"+OLD)){
      return new Response(JSON.stringify({success:true,result:version(OLD,{wrongR2:badOld})}),{status:200});
    }
    throw Error("Unexpected URL");
  };
  return {fetcher,deploy:(env,id)=>{
    assert.equal(env.GITHUB_REF,"refs/heads/main");
    assert.equal(id,OLD);
    current=id;
  },get:()=>current};
}
test("owner-only protected main action required before any historic version lookup",()=>{
  assert.equal(assertScope(env),true);
  for(const changed of [{GITHUB_ACTOR:"other"},{GITHUB_REF_NAME:"dev"},
    {REAL_APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING"},
    {GITHUB_EVENT_NAME:"pull_request"},{GITHUB_RUN_ID:"x"}])
    assert.throws(()=>assertScope({...env,...changed}));
});
test("only matching read-only QA baseline with Resend, Turnstile and exact R2 bucket is accepted",()=>{
  assert.equal(inspectSafeBaseline(version(OLD),OLD),true);
  for(const changed of [
    version(OLD,{active:true}),
    version(OLD,{missingResend:true}),
    version(OLD,{wrongR2:true})
  ])assert.throws(()=>inspectSafeBaseline(changed,OLD));
});
test("history sorts safely and refuses multiple serving versions or duplicate timestamps",()=>{
  assert.deepEqual(historicalVersionIds({success:true,result:[
    deployment(OLD,1),deployment(NEW,0)
  ]}),[NEW,OLD]);
  const split={...deployment(NEW),versions:[
    {version_id:NEW,percentage:50},{version_id:OLD,percentage:50}
  ]};
  assert.deepEqual(historicalVersionIds({success:true,result:[split,deployment(OLD,1)]}),[OLD]);
  assert.throws(()=>historicalVersionIds({success:true,result:[]}));
  assert.throws(()=>historicalVersionIds({success:true,result:[
    {...deployment(NEW),created_on:"2026-12-11T21:20:00.000Z"},
    deployment(OLD,1)
  ]}),/UNSORTABLE/);
});
test("an incomplete QA release finds previous certified staging version, never production",async()=>{
  const fake=fakeCloudflare();
  const r=await findBaseline(env,fake.fetcher);
  assert.equal(r.restoreNeeded,true);
  assert.equal(r.servingId,NEW);
  assert.equal(r.id,OLD);
  const bad=fakeCloudflare({badOld:true});
  await assert.rejects(findBaseline(env,bad.fetcher),/QA_BASELINE_SAFE_VERSION_MISSING/);
});
test("owner action restores pre-email safe baseline and keeps a one-run rollback record",async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"applicant-qa-baseline-"));
  try{
    const context={...env,RUNNER_TEMP:temp};
    const fake=fakeCloudflare();
    const r=await ensureBaseline(context,{fetcher:fake.fetcher,deploy:fake.deploy});
    assert.equal(r.ok,true);
    assert.equal(r.restored,true);
    assert.equal(fake.get(),OLD);
    const record=JSON.parse(fs.readFileSync(path.join(temp,"applicant-staging-safe-baseline.json"),"utf8"));
    assert.equal(record.worker,WORKER);
    assert.equal(record.verifiedBaselineId,OLD);
    assert.equal(record.gitRunId,env.GITHUB_RUN_ID);
    assert.equal(await restoreBaseline(context,{fetcher:fake.fetcher,deploy:fake.deploy}),true);
    await assert.rejects(restoreBaseline({...context,GITHUB_RUN_ID:"other"},{
      fetcher:fake.fetcher,deploy:fake.deploy
    }));
  }finally{fs.rmSync(temp,{recursive:true,force:true});}
});
test("workflow restores baseline before preflight and always binds provider secret explicitly",()=>{
  const yaml=fs.readFileSync(".github/workflows/applicant-staging-real-email.yml","utf8");
  const script=fs.readFileSync("scripts/applicant-staging-real-email.mjs","utf8");
  assert.match(yaml,/TEACHER_STAGING_RESEND_API_KEY: \$\{\{ secrets\.TEACHER_STAGING_RESEND_API_KEY \}\}/);
  assert.ok(yaml.indexOf("applicant-staging-safe-baseline.mjs ensure") <
    yaml.indexOf("applicant-staging-owner-readiness.mjs"));
  assert.match(yaml,/applicant-staging-safe-baseline.mjs restore/);
  assert.match(yaml,/--secrets-file .* --keep-vars/);
  assert.match(script,/QA_PROTECTED_STAGING_RESEND_KEY_REQUIRED/);
  assert.match(script,/secrets.RESEND_API_KEY=provider/);
  assert.match(script,/TURNSTILE_SECRET:"1x0000000000000000000000000000000AA"/);
  assert.doesNotMatch(yaml,/--env production|PAYSTACK_SECRET_KEY/);
});
