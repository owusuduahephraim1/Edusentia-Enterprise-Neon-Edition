// One-owner-dispatch, one-email staging acceptance. No production requests or tokens in logs.
import fs from "node:fs";
import {spawnSync} from "node:child_process";
import {randomBytes,createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {assertOwnerScope,assertQaConnections,QA_BRANCH,QA_HOST} from "./applicant-staging-owner-readiness.mjs";
import {currentDeploymentSnapshot,normalizeBindings} from "./audit-resend-undeployed-worker-version.mjs";

export const ACTION="SEND_ONE_QA_VERIFICATION";
export const ORIGIN="https://edusentia-library-staging.pages.dev";
export const WORKER_URL="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";
export const WORKER_NAME="edusentia-enterprise-neon-api-staging";
export const QA_EMAIL="info@edusentia.com";
export const CFG_FILE="worker/.wrangler.applicant-qa.jsonc";
function refuse(code="APPLICANT_REAL_QA_REFUSED"){throw Error(code);}

export function guard(env){
  assertOwnerScope({...env,APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING"});
  if(env.REAL_APPLICANT_QA_ACTION!==ACTION ||
     env.GITHUB_HEAD_REF ||
     env.GITHUB_REF_NAME!=="main" ||
     !env.RUNNER_TEMP)refuse("QA_OWNER_DISPATCH_REQUIRED");
  assertQaConnections(env);
  if(!env.TEACHER_STAGING_SESSION_PEPPER ||
     env.TEACHER_STAGING_SESSION_PEPPER.length<32)refuse("QA_PEPPER_MISSING");
  return true;
}
export function prepareConfig(cfg){
  if(cfg?.name!=="edusentia-enterprise-neon-api" ||
     cfg?.env?.staging?.workers_dev!==true||
     cfg?.env?.staging?.vars?.APP_ORIGIN!==ORIGIN||
     cfg?.env?.staging?.vars?.APPLICANT_SETUP_URL!==ORIGIN+"/applicant-setup.html"||
     cfg?.env?.staging?.vars?.SCHOOL_ACCESS_GATE_ENABLED!=="true"||
     cfg?.env?.staging?.vars?.TURNSTILE_TEST_MODE!=="true"||
     cfg?.env?.staging?.vars?.BILLING_CHECKOUT_ENABLED!=="false"||
     cfg?.env?.staging?.vars?.PAYSTACK_MODE!=="disabled"||
     cfg?.env?.staging?.vars?.PAYSTACK_LIVE_APPROVED!=="false"||
     cfg?.env?.staging?.r2_buckets?.length!==1||
     cfg.env.staging.r2_buckets[0].bucket_name!=="edusentia-teacher-library-staging"||
     cfg.env.staging.triggers?.crons?.length!==0)refuse("QA_WORKER_CONFIG_UNSAFE");
  const safe=structuredClone(cfg);
  Object.assign(safe.env.staging.vars,{
    SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
    APPLICANT_QA_OWNER_INBOX:QA_EMAIL,
    EMAIL_FROM:"Edusentia <no-reply@notify.edusentia.com>",
    PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
    PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false"
  });
  return safe;
}
export function makeFiles(env,{applicantLoginEnabled=true}={}){
  guard(env);
  if(typeof applicantLoginEnabled!=="boolean")refuse("QA_CONFIG_MODE_INVALID");
  if(!/^[0-9a-f]{40}$/.test(String(env.GITHUB_SHA||"")))refuse("QA_COMMIT_UNKNOWN");
  const cfg=prepareConfig(JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8")));
  // Rebuild the safe staging baseline using the SAME protected, current
  // credentials as the QA candidate, but with applicant login explicitly off.
  // Do not reactivate historical versions with superseded secrets.
  if(!applicantLoginEnabled)cfg.env.staging.vars.SCHOOL_APPLICANT_LOGIN_ENABLED="false";
  const key=randomBytes(32).toString("hex");
  const secretPath=env.RUNNER_TEMP+"/applicant-staging-secrets.json";
  fs.writeFileSync(CFG_FILE,JSON.stringify(cfg,null,2)+"\n",{mode:0o600});
  // Set the public Cloudflare test secret explicitly so every version passes
  // the protected binding inventory. It is never a production site secret.
  const secrets={
    DATABASE_URL:env.TEACHER_STAGING_WORKER_NEON_URL,
    SESSION_PEPPER:env.TEACHER_STAGING_SESSION_PEPPER,
    TURNSTILE_SECRET:"1x0000000000000000000000000000000AA",
    APPLICANT_QA_REGISTRATION_SECRET:key
  };
  // Rebind a dedicated QA-only Resend API key on EVERY deployment. The
  // observed #13 Wrangler upload contained only three new secret bindings,
  // and the serving version did not prove Resend was preserved. Never depend
  // on an opaque prior Worker version to retain email credentials implicitly.
  const provider=String(env.TEACHER_STAGING_RESEND_API_KEY||"");
  if(!/^re_[A-Za-z0-9_-]{16,}$/.test(provider))
    refuse("QA_PROTECTED_STAGING_RESEND_KEY_REQUIRED");
  secrets.RESEND_API_KEY=provider;
  fs.writeFileSync(secretPath,JSON.stringify(secrets),{mode:0o600});
  return {config:CFG_FILE,secrets:secretPath};
}
// The general-purpose normalizer intentionally returns only name/type/text.
// Applicant QA also needs the R2 bucket's immutable name to attest isolation.
// Preserve ONLY safe binding metadata here; never capture or log secret values.
export function normalizeQaVersionBindings(raw){
  const items=Array.isArray(raw)?raw:
    raw&&typeof raw==="object"
      ?Object.entries(raw).map(([name,item])=>({name,...item}))
      :null;
  if(!items?.length)refuse("QA_BINDING_METADATA_UNAVAILABLE");
  return items.map(item=>{
    if(!item||typeof item.name!=="string"||!item.name||
       typeof item.type!=="string")refuse("QA_BINDING_METADATA_INVALID");
    if(item.type==="r2_bucket"){
      if(typeof item.bucket_name!=="string"||!item.bucket_name)
        refuse("QA_R2_BUCKET_METADATA_UNAVAILABLE");
      return {name:item.name,type:item.type,bucket_name:item.bucket_name};
    }
    return {name:item.name,type:item.type,
      text:item.type==="plain_text"?item.text:undefined};
  });
}
export function verifyBindings(bindings,checkout=null){
  const b=new Map(bindings.map(x=>[x.name,x]));
  if(b.size!==bindings.length)refuse("QA_DUPLICATE_BINDINGS");
  for(const name of ["DATABASE_URL","SESSION_PEPPER","RESEND_API_KEY","TURNSTILE_SECRET","APPLICANT_QA_REGISTRATION_SECRET"]){
    if(b.get(name)?.type!=="secret_text")refuse("QA_REQUIRED_SECRET_MISSING");
  }
  const approvedSender=b.get("EMAIL_FROM");
  if(!approvedSender||!["secret_text","plain_text"].includes(approvedSender.type)||
    (approvedSender.type==="plain_text"&&
      approvedSender.text!=="Edusentia <no-reply@notify.edusentia.com>"))refuse("QA_SENDER_UNAPPROVED");
  const expected={
    APP_ORIGIN:ORIGIN,
    APPLICANT_SETUP_URL:ORIGIN+"/applicant-setup.html",
    SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
    APPLICANT_QA_OWNER_INBOX:QA_EMAIL,
    SCHOOL_ACCESS_GATE_ENABLED:"true",TURNSTILE_TEST_MODE:"true",
    PAYSTACK_MODE:"disabled",BILLING_CHECKOUT_ENABLED:"false",
    PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"
  };
  if(checkout){
    if(checkout.PAYSTACK_MODE!=="test"||checkout.BILLING_CHECKOUT_ENABLED!=="true"||
       checkout.PAYSTACK_LIVE_APPROVED!=="false"||checkout.PAYSTACK_WEBHOOK_SIGNING_MODE!=="legacy"||
       !(Date.parse(checkout.PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT)>Date.now()&&
         Date.parse(checkout.PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT)<=Date.now()+3600000))refuse("QA_TEST_WINDOW_INVALID");
    Object.assign(expected,{PAYSTACK_MODE:"test",BILLING_CHECKOUT_ENABLED:"true",
      PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT:checkout.PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT});
  }
  for(const [key,value] of Object.entries(expected)){
    if(b.get(key)?.type!=="plain_text"||b.get(key)?.text!==value)refuse("QA_BINDING_MISMATCH");
  }
  if(b.get("OBJECTS")?.type!=="r2_bucket"||
     b.get("OBJECTS")?.bucket_name!=="edusentia-teacher-library-staging")refuse("QA_STORAGE_NOT_ISOLATED");
  return true;
}
async function cloudflareGet(path,env,fetcher=fetch){
  const url="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+
    "/workers/scripts/"+WORKER_NAME+path;
  let result;
  try{result=await fetcher(url,{
    headers:{authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN},
    method:"GET",redirect:"error",signal:AbortSignal.timeout(15000)
  });}catch{refuse("QA_CLOUDFLARE_UNREACHABLE");}
  if(!result.ok)refuse("QA_CLOUDFLARE_STATUS_"+result.status);
  const data=await result.json().catch(()=>null);
  if(data?.success!==true)refuse("QA_CLOUDFLARE_INVALID");
  return data;
}
// Caller must validate its own protected workflow scope before invoking this
// read-only attestation. Does not send email, mutate data or deploy a Worker.
export async function attestServingApplicantWorker(env){
  const before=currentDeploymentSnapshot(await cloudflareGet("/deployments",env));
  if(before.versions.length!==1)refuse("QA_SERVING_SPLIT");
  const id=before.versions[0].version_id;
  const version=(await cloudflareGet("/versions/"+encodeURIComponent(id),env)).result;
  if(version?.id!==id)refuse("QA_VERSION_MISMATCH");
  verifyBindings(normalizeQaVersionBindings(version.resources?.bindings));
  const after=currentDeploymentSnapshot(await cloudflareGet("/deployments",env));
  if(JSON.stringify(after)!==JSON.stringify(before))refuse("QA_DEPLOYMENT_MOVED");
  return {ok:true,stagingOnly:true,oneServingVersion:true,
    qaSecretAndSenderPresent:true,versionId:id};
}
export async function confirmServing(env=process.env){
  guard(env);
  return attestServingApplicantWorker(env);
}
export function readQaSql(query,env=process.env){
  const db=new URL(env.TEACHER_STAGING_ADMIN_NEON_URL);
  if(db.hostname!==QA_HOST||db.pathname!=="/edusentia"||
     decodeURIComponent(db.username)!=="edusentia_qa_auditor")refuse("QA_DB_UNSAFE");
  const vars={...env,PGHOST:QA_HOST,PGUSER:"edusentia_qa_auditor",
    PGPASSWORD:decodeURIComponent(db.password),PGDATABASE:"edusentia",
    PGSSLMODE:"require",PGOPTIONS:"-c default_transaction_read_only=on -c statement_timeout=10000"};
  const result=spawnSync("psql",["-XAt","-v","ON_ERROR_STOP=1","-c",query],{
    encoding:"utf8",timeout:25000,env:vars,stdio:["ignore","pipe","pipe"]
  });
  if(result.status!==0||result.error)refuse("QA_DATABASE_READ_FAILED");
  return result.stdout.trim();
}
export const BEFORE_SQL=[
  "select case when current_database()='edusentia'",
  "and current_setting('neon.branch_id',true)='"+QA_BRANCH+"'",
  "and current_user='edusentia_qa_auditor'",
  "and (select count(*) from platform.school_registrations)=0",
  "and (select count(*) from platform.registration_applicant_accounts)=0",
  "then 'READY' else 'BLOCKED' end"
].join(" ");
export const AFTER_SQL=[
  "select case when current_database()='edusentia'",
  "and current_setting('neon.branch_id',true)='"+QA_BRANCH+"'",
  "and (select count(*) from platform.school_registrations where school_name='QA Applicant Verified Email Pilot'",
  "and lower(contact_email)='info@edusentia.com' and status='pending')=1",
  "and (select count(*) from platform.registration_applicant_accounts a",
  "join platform.school_registrations r on r.id=a.registration_id",
  "where r.school_name='QA Applicant Verified Email Pilot' and a.email_normalized='info@edusentia.com'",
  "and a.verification_token_hash is not null and a.verified_at is null",
  "and a.verification_expires_at>now())=1",
  "then 'READY' else 'BLOCKED' end"
].join(" ");
async function httpJson(path,options={}){
  const response=await fetch(WORKER_URL+path,{
    redirect:"error",signal:AbortSignal.timeout(20000),...options
  });
  let data;
  try{data=await response.json();}catch{data=null;}
  return {status:response.status,body:data};
}
// Cloudflare Pages uses clean HTML URLs. Only the two approved same-origin
// redirects are permitted; the resulting bytes must still match Git exactly.
export function trustedQaPagesRedirect(page,requestUrl,location){
  if(!["applicant-setup.html","applicant-status.html"].includes(page)||!location)return null;
  let requested,target;
  try{requested=new URL(requestUrl);target=new URL(location,requested);}
  catch{return null;}
  if(requested.origin!==ORIGIN||requested.pathname!=="/"+page||
     requested.username||requested.password||requested.hash||
     requested.searchParams.size!==1||!requested.searchParams.has("qa"))return null;
  if(target.origin!==ORIGIN||target.pathname!=="/"+page.slice(0,-5)||
     target.username||target.password||target.hash||
     (target.search&&target.search!==requested.search))return null;
  target.search=requested.search;
  return target.href;
}
export async function verifyStagingPages(){
  const digest=data=>createHash("sha256").update(data).digest("hex");
  for(const page of ["config.js","applicant-setup.html","applicant-status.html","applicant-onboarding.js"]){
    const expected=digest(fs.readFileSync("frontend/"+page));
    let matched=false;
    // Pages canonicalizes .html to a clean URL. Validate the exact redirect
    // path and origin before following, then keep strict byte-for-byte SHA-256.
    // Publication may propagate after Wrangler finishes, so retry before send.
    for(let attempt=0;attempt<15;attempt++){
      const requestUrl=ORIGIN+"/"+page+"?qa="+
        encodeURIComponent(process.env.GITHUB_SHA+"-"+attempt);
      const options={redirect:"manual",signal:AbortSignal.timeout(15000),
        headers:{"Cache-Control":"no-cache"}};
      let remote=await fetch(requestUrl,options).catch(()=>null);
      if(remote&&[301,302,307,308].includes(remote.status)){
        const canonical=trustedQaPagesRedirect(page,requestUrl,remote.headers.get("location"));
        remote=canonical?await fetch(canonical,{...options,redirect:"error"}).catch(()=>null):null;
      }
      if(remote?.ok&&digest(Buffer.from(await remote.arrayBuffer()))===expected){
        matched=true;break;
      }
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
    if(!matched)refuse("QA_PAGES_SOURCE_MISMATCH");
  }
  return true;
}
export async function sendOne(env=process.env){
  guard(env);
  if(readQaSql(BEFORE_SQL,env)!=="READY")refuse("QA_NOT_EMPTY");
  await confirmServing(env);
  await verifyStagingPages();
  const key=JSON.parse(fs.readFileSync(env.RUNNER_TEMP+"/applicant-staging-secrets.json","utf8"))?.APPLICANT_QA_REGISTRATION_SECRET;
  if(!/^[a-f0-9]{64}$/.test(String(key||"")))refuse("QA_EPHEMERAL_KEY_UNAVAILABLE");
  const health=await httpJson("/api/health");
  if(health.status!==200||health.body?.database!==true||health.body?.storage!==true)
    refuse("QA_STAGING_HEALTH_UNAVAILABLE");
  const deny=await httpJson("/api/public/school-registration",{
    method:"POST",headers:{"origin":ORIGIN,"content-type":"application/json"},
    body:JSON.stringify({schoolName:"Unauthorized QA",contactName:"No access",
      contactEmail:"outsider@example.test",institutionType:"basic_jhs",turnstileToken:"XXXX.DUMMY.TOKEN.XXXX"})
  });
  if(deny.status!==403||deny.body?.error?.code!=="applicant_qa_restricted")
    refuse("QA_PUBLIC_REGISTRATION_NOT_BLOCKED");
  // Exactly ONE POST with the ephemeral key, to the fixed owner-controlled inbox.
  const accepted=await httpJson("/api/public/school-registration",{
    method:"POST",
    headers:{"origin":ORIGIN,"content-type":"application/json",
      "x-edusentia-qa-authorization":key},
    body:JSON.stringify({
      schoolName:"QA Applicant Verified Email Pilot",contactName:"QA Owner",
      contactEmail:QA_EMAIL,contactPhone:"",country:"Ghana",
      institutionType:"basic_jhs",turnstileToken:"XXXX.DUMMY.TOKEN.XXXX"
    })
  });
  if(accepted.status!==201||accepted.body?.emailVerificationRequired!==true||
     accepted.body?.registration?.status!=="pending")
    refuse("QA_REAL_EMAIL_REQUEST_NOT_ACCEPTED_HTTP_"+accepted.status);
  // Never print provider payload, registration reference, verification link or token.
  if(readQaSql(AFTER_SQL,env)!=="READY")refuse("QA_REGISTRATION_NOT_IN_SYNTHETIC_MASTER");
  const noSession=await httpJson("/api/public/applicant/session");
  if(noSession.status!==401)refuse("QA_ANONYMOUS_APPLICANT_ACCESS");
  console.log(JSON.stringify({
    ok:true,stagingOnly:true,
    realProviderAcceptedViaWorker:true,privateOwnerInboxReceiptNotYetVerified:true,
    syntheticQaApplicantPending:true,unauthorizedRegistrationDenied:true,
    pendingApplicantHasNoAnonymousSession:true,noPayments:true,
    productionWorkerUnchanged:true,noVerificationTokenLogged:true
  }));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const stage=process.argv[2];
  (async()=>{
    if(stage==="prepare"){const files=makeFiles(process.env);console.log("QA temporary config and encrypted-bound secret files prepared (contents withheld).");}
    else if(stage==="verify"){await confirmServing();console.log("Serving staging version, sender binding and access gates verified.");}
    else if(stage==="send"){await sendOne();}
    else refuse("QA_INVALID_ACTION");
  })().catch(err=>{
    // Only stable, pre-declared QA refusal codes can reach logs. Never output
    // Cloudflare response bodies, URLs, environment variables or tokens.
    const message=String(err?.message||"");
    const code=/^QA_[A-Z0-9_]+$/.test(message)?message:"QA_STAGING_VERIFY_FAILED";
    console.error("Protected staging applicant gate: "+code+". No production changes.");
    process.exitCode=1;
  });
}
