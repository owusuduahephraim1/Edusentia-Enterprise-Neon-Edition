import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";
import {
 ACTION,ORIGIN,QA_EMAIL,WORKER_URL,prepareConfig,verifyBindings,normalizeQaVersionBindings,
 BEFORE_SQL,AFTER_SQL,guard,trustedQaPagesRedirect,verifyStagingPages
} from "../scripts/applicant-staging-real-email.mjs";

const source=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
const js=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const policy=vm.runInNewContext(js+"\n({qaMutationAuthorized,qaRecipientAuthorized})",{
  URL,Error,Object,String,Number,Boolean,JSON
});
const key="ab".repeat(32);
const staging={
  TURNSTILE_TEST_MODE:"true",APP_ORIGIN:ORIGIN,
  BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",PAYSTACK_LIVE_APPROVED:"false",
  APPLICANT_QA_REGISTRATION_SECRET:key,APPLICANT_QA_OWNER_INBOX:QA_EMAIL
};
const request=value=>({headers:{get:name=>name==="x-edusentia-qa-authorization"?value:null}});

test("staging registration requires private ephemeral header even when Turnstile test is permissive",()=>{
  assert.equal(policy.qaMutationAuthorized(staging,request(key)),true);
  for(const value of ["",undefined,"wrong",key.toUpperCase(),"cd".repeat(32)]){
    assert.equal(policy.qaMutationAuthorized(staging,request(value)),false);
  }
  assert.equal(policy.qaMutationAuthorized({...staging,APPLICANT_QA_REGISTRATION_SECRET:""},request(key)),false);
  assert.equal(policy.qaMutationAuthorized({...staging,PAYSTACK_MODE:"live"},request(key)),false);
  assert.equal(policy.qaMutationAuthorized({...staging,APP_ORIGIN:"https://app.edusentia.com"},request(key)),false);
});
test("only owner-controlled real inbox may receive test-mode applicant email",()=>{
  assert.equal(policy.qaRecipientAuthorized(staging,QA_EMAIL),true);
  for(const value of ["outsider@example.test","another@edusentia.com","contact@school.invalid"]){
    assert.equal(policy.qaRecipientAuthorized(staging,value),false);
  }
  assert.equal(policy.qaRecipientAuthorized({...staging,APPLICANT_QA_OWNER_INBOX:""},QA_EMAIL),false);
  const prod={...staging,TURNSTILE_TEST_MODE:"false"};
  assert.equal(policy.qaMutationAuthorized(prod,request("")),true);
  assert.equal(policy.qaRecipientAuthorized(prod,"applicant@school.example"),true);
});
test("legacy test-Turnstile staging registration is fail-closed before applicant opt-in",()=>{
  assert.ok(source.includes('if(env.TURNSTILE_TEST_MODE==="true"&&path==="/api/public/school-registration")'));
  assert.match(source,/applicant_qa_disabled/);
  assert.match(source,/if\(!enabled\(env\)\)/);
});
test("staging-only gate applies to both registration and verification resend, never prod login",()=>{
  assert.match(source,/path==="\/api\/public\/school-registration"\)\{\n\s*if\(!qaMutationAuthorized/);
  assert.match(source,/path==="\/api\/public\/applicant\/resend"\)\{\n\s*if\(!qaMutationAuthorized/);
  assert.match(source,/if\(!qaRecipientAuthorized\(env,email\)\)/);
  const loginSection=source.split('if(method==="POST"&&path==="/api/public/applicant/login"){')[1] || '';
  assert.ok(loginSection.length > 0);
  assert.doesNotMatch(loginSection.split('if(method==="GET"&&path==="/api/public/applicant/session"){')[0], /qaMutationAuthorized/);
});
test("temporary Wrangler config is staging-only and forces every commercial switch off",()=>{
  const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  const safe=prepareConfig(config);
  assert.equal(safe.name,config.name);
  assert.equal(safe.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(safe.vars.PAYSTACK_MODE,"disabled");
  assert.equal(safe.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(safe.env.staging.vars.APPLICANT_QA_OWNER_INBOX,QA_EMAIL);
  assert.equal(safe.env.staging.vars.EMAIL_FROM,"Edusentia <no-reply@notify.edusentia.com>");
  assert.equal(safe.env.staging.vars.PAYSTACK_WEBHOOK_SIGNING_MODE,"disabled");
  assert.equal(safe.env.staging.r2_buckets[0].bucket_name,"edusentia-teacher-library-staging");
  assert.equal(config.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,undefined);
  assert.throws(()=>prepareConfig({...config,env:{...config.env,staging:{
    ...config.env.staging,vars:{...config.env.staging.vars,PAYSTACK_MODE:"live"}
  }}}),/QA_WORKER_CONFIG_UNSAFE/);
});
test("protected real staging deployment validates secret names, R2, exact flags and sender",()=>{
  const keyName=(name,value)=>({name,type:"plain_text",text:value});
  const bindings=[
    ...["DATABASE_URL","SESSION_PEPPER","RESEND_API_KEY","TURNSTILE_SECRET","APPLICANT_QA_REGISTRATION_SECRET"].map(name=>({name,type:"secret_text"})),
    keyName("EMAIL_FROM","Edusentia <no-reply@notify.edusentia.com>"),
    keyName("APP_ORIGIN",ORIGIN),
    keyName("APPLICANT_SETUP_URL",ORIGIN+"/applicant-setup.html"),
    keyName("SCHOOL_APPLICANT_LOGIN_ENABLED","true"),
    keyName("APPLICANT_QA_OWNER_INBOX",QA_EMAIL),
    keyName("SCHOOL_ACCESS_GATE_ENABLED","true"),
    keyName("TURNSTILE_TEST_MODE","true"),
    keyName("PAYSTACK_MODE","disabled"),
    keyName("BILLING_CHECKOUT_ENABLED","false"),
    keyName("PAYSTACK_LIVE_APPROVED","false"),
    keyName("PAYSTACK_WEBHOOK_SIGNING_MODE","disabled"),
    {name:"OBJECTS",type:"r2_bucket",bucket_name:"edusentia-teacher-library-staging"}
  ];
  assert.equal(verifyBindings(bindings),true);
  const normalized=normalizeQaVersionBindings(bindings);
  assert.equal(verifyBindings(normalized),true);
  assert.equal(normalized.find(x=>x.name==="OBJECTS").bucket_name,
    "edusentia-teacher-library-staging");
  const mapping=Object.fromEntries(bindings.map(({name,...metadata})=>[name,metadata]));
  assert.equal(verifyBindings(normalizeQaVersionBindings(mapping)),true);
  assert.throws(()=>normalizeQaVersionBindings(bindings.map(x=>
    x.name==="OBJECTS"?{name:x.name,type:x.type}:x
  )),/QA_R2_BUCKET_METADATA_UNAVAILABLE/);
  for(const [name,value] of [
    ["SCHOOL_APPLICANT_LOGIN_ENABLED","false"],["PAYSTACK_MODE","live"],
    ["APP_ORIGIN","https://app.edusentia.com"],["APPLICANT_QA_OWNER_INBOX","other@example.com"]
  ])assert.throws(()=>verifyBindings(bindings.map(b=>b.name===name?{...b,text:value}:b)),/QA_BINDING_MISMATCH/);
  assert.throws(()=>verifyBindings(bindings.filter(b=>b.name!=="RESEND_API_KEY")) ,/QA_REQUIRED_SECRET_MISSING/);
  assert.throws(()=>verifyBindings(bindings.filter(b=>b.name!=="TURNSTILE_SECRET")) ,/QA_REQUIRED_SECRET_MISSING/);
});
test("Cloudflare Pages clean-URL canonicalization is exact-origin and preserves SHA-256 validation",async()=>{
  const request=ORIGIN+"/applicant-setup.html?qa=known-sha-1";
  assert.equal(trustedQaPagesRedirect("applicant-setup.html",request,"/applicant-setup"),
    ORIGIN+"/applicant-setup?qa=known-sha-1");
  assert.equal(trustedQaPagesRedirect("applicant-setup.html",request,
    ORIGIN+"/applicant-setup?qa=known-sha-1"),ORIGIN+"/applicant-setup?qa=known-sha-1");
  for(const location of ["https://app.edusentia.com/applicant-setup",
    "//attacker.example/applicant-setup","/applicant-setup/","/applicant-setup?qa=changed",
    "/applicant-status","/applicant-setup#fragment"]){
    assert.equal(trustedQaPagesRedirect("applicant-setup.html",request,location),null);
  }
  assert.equal(trustedQaPagesRedirect("config.js",ORIGIN+"/config.js?qa=test","/config"),null);
  const priorFetch=globalThis.fetch,oldSha=process.env.GITHUB_SHA,requests=[];
  process.env.GITHUB_SHA="qa-test-commit";
  globalThis.fetch=async(url,options)=>{
    const u=new URL(url);requests.push({pathname:u.pathname,redirect:options.redirect});
    assert.equal(u.origin,ORIGIN);
    if(["/applicant-setup.html","/applicant-status.html"].includes(u.pathname))
      return new Response(null,{status:308,headers:{location:u.pathname.slice(0,-5)+u.search}});
    const filename=u.pathname.replace(/^\\//,"")+
      (["/applicant-setup","/applicant-status"].includes(u.pathname)?".html":"");
    return new Response(fs.readFileSync("frontend/"+filename),{status:200});
  };
  try{
    assert.equal(await verifyStagingPages(),true);
    assert.equal(requests.filter(r=>r.redirect==="error").length,2);
    assert.equal(requests.filter(r=>r.redirect==="manual").length,4);
  }finally{
    globalThis.fetch=priorFetch;
    if(oldSha===undefined)delete process.env.GITHUB_SHA;else process.env.GITHUB_SHA=oldSha;
  }
});

test("read-only QA master before and after verifies exact synthetic identity without exposing token",()=>{
  assert.match(BEFORE_SQL,/neon.branch_id/);
  assert.match(AFTER_SQL,/QA Applicant Verified Email Pilot/);
  assert.match(AFTER_SQL,/verification_token_hash is not null/);
  assert.match(AFTER_SQL,/verified_at is null/);
  assert.doesNotMatch(AFTER_SQL,/\b(delete|update|insert|truncate)\b/i);
});
test("owner-only manual workflow performs only one real applicant registration request",()=>{
  const yaml=fs.readFileSync(".github/workflows/applicant-staging-real-email.yml","utf8");
  const script=fs.readFileSync("scripts/applicant-staging-real-email.mjs","utf8");
  assert.match(yaml,/workflow_dispatch:/);
  assert.match(yaml,/SEND_ONE_QA_VERIFICATION/);
  assert.match(yaml,/environment: teacher-library-staging/);
  assert.match(yaml,/--env staging/);
  assert.match(yaml,/--secrets-file/);
  assert.doesNotMatch(yaml,/--env production|wrangler deploy(?![^\n]*--env staging)/);
  assert.match(script,/Exactly ONE POST/);
  assert.match(script,/info@edusentia.com/);
  assert.match(script,/applicant_qa_restricted/);
  assert.doesNotMatch(script,/api\.edusentia\.com|PAYSTACK_SECRET_KEY/);
});
test("owner real-email action requires dedicated intent and cannot borrow staging read-only input",()=>{
  const env={
    GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
    GITHUB_REF:"refs/heads/main",GITHUB_REF_NAME:"main",
    GITHUB_ACTOR:"owusuduahephraim1",GITHUB_EVENT_NAME:"workflow_dispatch",
    CLOUDFLARE_ACCOUNT_ID:"a".repeat(32),CLOUDFLARE_API_TOKEN:"synthetic-token-long-enough",
    TEACHER_STAGING_EXPECTED_HOST:"ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech",
    TEACHER_STAGING_WORKER_NEON_URL:"postgresql://edusentia_worker_login:synthetic@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require",
    TEACHER_STAGING_ADMIN_NEON_URL:"postgresql://edusentia_qa_auditor:synthetic@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require",
    TEACHER_STAGING_SESSION_PEPPER:"synthetic-32-character-length-secret",
    REAL_APPLICANT_QA_ACTION:ACTION,RUNNER_TEMP:"/tmp"
  };
  assert.equal(guard(env),true);
  for(const extra of [{REAL_APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING"},
    {GITHUB_REF:"refs/heads/other"},{GITHUB_ACTOR:"other"}]){
    assert.throws(()=>guard({...env,...extra}));
  }
});
