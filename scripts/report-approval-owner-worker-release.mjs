// Owner-only commercial Worker release, with zero-traffic upload and exact rollback.
// Strictly additive report-policy route. All payment/Resend/reset bindings remain intact.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {buildConfig,findNewVersion} from "./public-ghs-inactive-upload.mjs";
import {validateOriginal,compareResetMetadata} from "./school-admin-reset-live-release.mjs";
import {latestServingVersion,promoteWithRollback,WORKER}
  from "./fec-gh2-promote-rollback.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";

const ACTION="AUTHORIZE_OPTIONAL_REPORT_APPROVAL_RELEASE";
const ORIGINAL_TAG="school-admin-reset-49049412468-1";
const IDENTIFIER=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const API="https://api.edusentia.com";
function deny(code){throw Error("REPORT_APPROVAL_OWNER_RELEASE_"+code);}
export function ownerOnly(env){
  if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
     env.GITHUB_ACTOR!=="owusuduahephraim1"||
     env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
     env.GITHUB_REF!=="refs/heads/main"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
     env.REPORT_APPROVAL_RELEASE_ACTION!==ACTION||
     !/^[0-9]+$/.test(String(env.GITHUB_RUN_ID||"")))
     deny("EXPLICIT_OWNER_DISPATCH_REQUIRED");
  return true;
}
function appendEnv(env,key,value){
  if(!env.GITHUB_ENV)deny("GITHUB_ENV_REQUIRED");
  fs.appendFileSync(env.GITHUB_ENV,key+"="+value+"\n");
}
async function cloudflare(env,url){
  if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
     String(env.CLOUDFLARE_API_TOKEN||"").length<20)deny("PROTECTED_CLOUDFLARE_ACCESS_REQUIRED");
  let response;
  try{
    response=await fetch("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+url,{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"}
    });
  }catch{deny("PROTECTED_CLOUDFLARE_READ_UNAVAILABLE");}
  if(response.status!==200)deny("CLOUDFLARE_HTTP_REJECTED");
  const body=await response.json().catch(()=>null);
  if(body?.success!==true||!body.result)deny("CLOUDFLARE_RESPONSE_INVALID");
  return body.result;
}
const deployments="/workers/scripts/"+WORKER+"/deployments";
const version=id=>"/workers/workers/"+WORKER+"/versions/"+id;
async function serving(env){return latestServingVersion(await cloudflare(env,deployments));}
export function pinnedServingVersion(versions,servingId){
  const list=Array.isArray(versions)?versions:versions?.versions;
  const matching=(list||[]).filter(v=>Object.values(v.annotations||{}).includes(ORIGINAL_TAG));
  if(matching.length!==1||!IDENTIFIER.test(String(matching[0]?.id))||
     matching[0].id!==servingId)deny("LAST_OWNER_APPROVED_RESET_VERSION_NOT_SERVING");
  return servingId;
}
async function verifySafePublicPaths(fetcher=fetch){
  const headers={method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
    headers:{"Cache-Control":"no-cache"}};
  const [reset,webhook,email]=await Promise.all([
    fetcher(API+"/api/public/password-reset-capability",headers),
    fetcher(API+"/api/billing/paystack/webhook",headers),
    fetcher(API+"/api/platform/notifications/email",headers)
  ]);
  const status=await reset.json().catch(()=>null);
  if(reset.status!==200||status?.ok!==true||status?.passwordResetEmailEnabled!==true)
    deny("SCHOOL_PASSWORD_RESET_CAPABILITY_MISSING");
  if(webhook.status!==405)deny("PAYSTACK_WEBHOOK_METHOD_CHANGED");
  if(![401,403].includes(email.status))deny("PROTECTED_EMAIL_ACCESS_CHANGED");
}
export async function preflight(env=process.env){
  ownerOnly(env);
  if(!env.PAYSTACK_LIVE_PILOT_SECRET_KEY||
     !env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET||
     !env.BOOTSTRAP_DATABASE_URL)deny("RELEASE_PROTECTED_SECRETS_MISSING");
  const servingId=await serving(env);
  if(!IDENTIFIER.test(servingId))deny("SERVING_VERSION_INVALID");
  const [metadata,versions]=await Promise.all([
    cloudflare(env,version(servingId)),cloudflare(env,"/workers/workers/"+WORKER+"/versions")
  ]);
  validateOriginal(metadata);
  if(metadata.bindings?.find(b=>b.name==="SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED")?.text!=="true")
    deny("PRODUCTION_PASSWORD_RESET_MUST_REMAIN_ON");
  pinnedServingVersion(versions,servingId);
  await verifySafePublicPaths();
  if(await serving(env)!==servingId)deny("CONCURRENT_RELEASE");
  appendEnv(env,"REPORT_APPROVAL_ORIGINAL_VERSION",servingId);
  appendEnv(env,"REPORT_APPROVAL_RELEASE_PREFLIGHT_PASSED","true");
  console.log("REPORT_APPROVAL_PINNED_LIVE_COMMERCIAL_RESET_EMAIL_PREFLIGHT_PASSED");
  return {ok:true,readOnly:true};
}
export function liveConfig(cfg,env){
  ownerOnly(env);
  if(env.REPORT_APPROVAL_RELEASE_PREFLIGHT_PASSED!=="true"||
     env.REPORT_APPROVAL_DB_MIGRATION_PASSED!=="true"||
     cfg?.vars?.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="false"||
     cfg?.vars?.BILLING_CHECKOUT_ENABLED!=="false")
    deny("FROZEN_CANDIDATE_OR_MIGRATION_NOT_VERIFIED");
  const result=buildConfig(cfg,env);
  result.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED="true";
  result.vars.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED="true";
  if(result.vars.PAYSTACK_MODE!=="live"||
     result.vars.BILLING_CHECKOUT_ENABLED!=="true"||
     result.vars.PAYSTACK_LIVE_APPROVED!=="true"||
     result.workers_dev!==false||result.preview_urls!==false)
    deny("PROTECTED_PAYMENT_CONFIGURATION_DRIFT");
  return result;
}
export async function attest(env,{promoted=false}={}){
  ownerOnly(env);
  const original=String(env.REPORT_APPROVAL_ORIGINAL_VERSION||"");
  const candidate=String(env.REPORT_APPROVAL_CANDIDATE_VERSION||"");
  if(!IDENTIFIER.test(original)||!IDENTIFIER.test(candidate)||candidate===original||
     env.REPORT_APPROVAL_DB_MIGRATION_PASSED!=="true")
    deny("CANDIDATE_OR_TENANT_SCHEMA_NOT_VERIFIED");
  const expected=promoted?candidate:original;
  if(await serving(env)!==expected)deny("SERVING_VERSION_DRIFT");
  const [before,after]=await Promise.all([cloudflare(env,version(original)),cloudflare(env,version(candidate))]);
  compareResetMetadata(before,after);
  if(await serving(env)!==expected)deny("CONCURRENT_RELEASE");
  return {ok:true,bindingsProtected:true,servingExpected:true};
}
export async function upload(env=process.env,run=execFileSync){
  ownerOnly(env);
  if(env.REPORT_APPROVAL_RELEASE_PREFLIGHT_PASSED!=="true"||
     env.REPORT_APPROVAL_DB_MIGRATION_PASSED!=="true"||
     !IDENTIFIER.test(String(env.REPORT_APPROVAL_ORIGINAL_VERSION||""))||
     !env.RUNNER_TEMP||!env.GITHUB_ENV)deny("OWNER_PROTECTED_GATES_MISSING");
  if(await serving(env)!==env.REPORT_APPROVAL_ORIGINAL_VERSION)
    deny("SERVING_CHANGED_BEFORE_UPLOAD");
  const root=path.resolve("candidate/worker");
  const cfg=liveConfig(JSON.parse(fs.readFileSync(path.join(root,"wrangler.jsonc"),"utf8")),env);
  const secrets=path.join(env.RUNNER_TEMP,"report-approval-live-secrets.json");
  const config=path.join(root,"wrangler-report-approval-upload.jsonc");
  const tag="report-approval-"+env.GITHUB_RUN_ID+"-"+String(env.GITHUB_RUN_ATTEMPT||"1");
  try{
    fs.writeFileSync(config,JSON.stringify(cfg,null,2)+"\n",{mode:0o600});
    fs.writeFileSync(secrets,JSON.stringify({
      PAYSTACK_SECRET_KEY:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
      PAYSTACK_WEBHOOK_SECRET:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
    }),{mode:0o600});
    run("npx",["--yes","wrangler@4.151.3","versions","upload",
      "--config",path.basename(config),"--env=","--strict","--keep-vars",
      "--secrets-file",secrets,"--experimental-provision=false","--experimental-auto-create=false",
      "--tag",tag,"--message","Protected optional report approval, ZERO TRAFFIC"],{
        cwd:root,timeout:120000,stdio:["ignore","pipe","pipe"],env
      });
    const listed=run("npx",["--yes","wrangler@4.151.3","versions","list","--json"],{
      cwd:root,timeout:60000,encoding:"utf8",stdio:["ignore","pipe","pipe"],env
    });
    const candidate=findNewVersion(JSON.parse(listed),tag);
    if(candidate===env.REPORT_APPROVAL_ORIGINAL_VERSION)deny("CANDIDATE_EQUALS_SERVING");
    appendEnv(env,"REPORT_APPROVAL_CANDIDATE_VERSION",candidate);
    await attest({...env,REPORT_APPROVAL_CANDIDATE_VERSION:candidate});
    console.log("REPORT_APPROVAL_ZERO_TRAFFIC_VERSION_VERIFIED_AND_NOT_SERVING");
    return {ok:true,trafficChanged:false};
  }finally{
    try{fs.unlinkSync(config);}catch{}
    try{fs.unlinkSync(secrets);}catch{}
  }
}
function deploy(candidate,message){
  execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
    candidate+"@100%","--name",WORKER,"--yes","--message",message],{
      cwd:"candidate/worker",timeout:120000,stdio:["ignore","pipe","pipe"],env:process.env
    });
}
export async function promote(env=process.env){
  ownerOnly(env);
  await attest(env);
  const original=env.REPORT_APPROVAL_ORIGINAL_VERSION,candidate=env.REPORT_APPROVAL_CANDIDATE_VERSION;
  await promoteWithRollback({
    original,candidate,
    serving:()=>serving(env),
    promote:async id=>deploy(id,"Owner-protected optional report approval, Paystack Live preserved"),
    rollback:async id=>deploy(id,"Emergency restoration of preceding verified Paystack Live release"),
    smoke:()=>verifyControlledPilotPublicApi(),
    afterPromotion:async()=>{
      await attest(env,{promoted:true});
      await verifySafePublicPaths();
    }
  });
  console.log("REPORT_APPROVAL_PRODUCTION_WORKER_SERVING_100_PERCENT");
  console.log("Original Paystack Live, email/reset bindings, payment state and recovery version preserved.");
  return {ok:true,rollbackAvailable:true,realPaymentInitiated:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const mode=process.argv[2];
    if(mode==="preflight")await preflight();
    else if(mode==="upload")await upload();
    else if(mode==="attest")await attest(process.env);
    else if(mode==="promote")await promote();
    else deny("UNKNOWN_RELEASE_OPERATION");
  }catch(e){
    const raw=String(e?.message||"");
    console.error("::error::"+(/^(REPORT_APPROVAL_OWNER_RELEASE_|FEC_RELEASE_)/.test(raw)?raw.slice(0,155):"REPORT_APPROVAL_OWNER_RELEASE_REJECTED"));
    process.exitCode=1;
  }
}
