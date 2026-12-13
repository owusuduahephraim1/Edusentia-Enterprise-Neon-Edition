// Owner-protected school password recovery deployment.
// Frozen approved commercial + platform email Worker, additive reset only.
// Never creates Paystack transactions, licences or customer records.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {buildConfig,findNewVersion} from "./public-ghs-inactive-upload.mjs";
import {HASH} from "./public-ghs-candidate-metadata.mjs";
import {latestServingVersion,promoteWithRollback,WORKER}
  from "./fec-gh2-promote-rollback.mjs";
import {verifyControlledPilotPublicApi} from "./controlled-applicant-pilot.mjs";

const ACTION="AUTHORIZE_SCHOOL_ADMIN_PASSWORD_RESET_PRODUCTION";
const ID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const CONFIG="wrangler-school-admin-reset-upload.jsonc";
const TARGET="https://api.edusentia.com";
function deny(code){throw Error("SCHOOL_ADMIN_RESET_RELEASE_"+code);}
export function ownerOnly(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
   env.GITHUB_ACTOR!=="owusuduahephraim1"||
   env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
   env.GITHUB_REF!=="refs/heads/main"||
   env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
   env.SCHOOL_ADMIN_RESET_RELEASE_ACTION!==ACTION||
   !/^[0-9]+$/.test(String(env.GITHUB_RUN_ID||"")))
   deny("EXPLICIT_OWNER_DISPATCH_REQUIRED");
 return true;
}
function bindingMap(value){
 if(!Array.isArray(value))deny("CLOUDFLARE_BINDING_METADATA_MISSING");
 const m=new Map();
 for(const b of value){
  if(typeof b?.name!=="string"||!b.name||!b.type||m.has(b.name))
   deny("INVALID_OR_DUPLICATE_BINDING");
  m.set(b.name,b);
 }
 return m;
}
function textFlag(map,key,val){
 const b=map.get(key);
 if(b?.type!=="plain_text"||b.text!==val)
   deny("REQUIRED_LIVE_CONFIG_"+key);
}
function secret(map,key){
 if(map.get(key)?.type!=="secret_text")
   deny("SECRET_BINDING_MISSING_"+key);
}
export function validateOriginal(version){
 const m=bindingMap(version?.bindings);
 textFlag(m,"PAYSTACK_MODE","live");
 textFlag(m,"BILLING_CHECKOUT_ENABLED","true");
 textFlag(m,"PAYSTACK_LIVE_APPROVED","true");
 textFlag(m,"PAYSTACK_COMMERCIAL_RELEASE","public-ghs-v1");
 textFlag(m,"PAYSTACK_COMMERCIAL_PRICE_SHA256",HASH);
 textFlag(m,"PLATFORM_EMAIL_NOTIFICATIONS_ENABLED","true");
 // Both the initial owner-controlled enablement and later owner-controlled
 // diagnostic-only releases are supported. The feature is permitted only
 // when its metadata is an explicit boolean text binding.
 const existing=m.get("SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED");
 if(existing&&(existing.type!=="plain_text"||
     !["false","true"].includes(String(existing.text))))
   deny("RESET_FLAG_METADATA_INVALID");
 for(const s of ["DATABASE_URL","PROVISIONER_DATABASE_URL",
   "SESSION_PEPPER","RESEND_API_KEY","EMAIL_FROM",
   "PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET"])
   secret(m,s);
 return m;
}
export function compareResetMetadata(previous,next){
 const prior=validateOriginal(previous);
 const after=bindingMap(next?.bindings);
 textFlag(after,"SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED","true");
 const newOnly=[...after.keys()].filter(k=>!prior.has(k));
 const removed=[...prior.keys()].filter(k=>!after.has(k));
 if(removed.length||JSON.stringify(newOnly)!==
   JSON.stringify(prior.has("SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED")?[]:["SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED"]))
   deny("UNEXPECTED_BINDING_INVENTORY_DIFF");
 for(const [name,b] of prior.entries()){
  if(name==="SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED"){
   // The only allowed transition is absent/false -> true, or true -> true.
   if(b.type!=="plain_text"||!["true","false"].includes(b.text))
     deny("RESET_FLAG_METADATA_INVALID");
   continue;
  }
  if(JSON.stringify(b)!==JSON.stringify(after.get(name)))
   deny("PROTECTED_CONFIG_CHANGED_"+name);
 }
 const beforeFlag=prior.get("SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED");
 return {ok:true,
  onlyResetFlagChanged:beforeFlag?.text!=="true",
  repeatOwnerProtectedRelease:beforeFlag?.text==="true",
  secretAndCommercialBindingsPreserved:true};
}
async function cf(env,resource,fetcher=fetch){
 let response;
 try{
  response=await fetcher("https://api.cloudflare.com/client/v4/accounts/"+
   env.CLOUDFLARE_ACCOUNT_ID+resource,{
    method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{"Authorization":"Bearer "+env.CLOUDFLARE_API_TOKEN,
     "Accept":"application/json"}
   });
 }catch{deny("CLOUDFLARE_READ_UNAVAILABLE");}
 if(response?.status!==200)deny("CLOUDFLARE_READ_HTTP_ERROR");
 const body=await response.json().catch(()=>null);
 if(body?.success!==true||body.result==null)
   deny("CLOUDFLARE_RESPONSE_UNVERIFIED");
 return body.result;
}
const deployments="/workers/scripts/"+WORKER+"/deployments";
const versionPath=id=>"/workers/workers/"+WORKER+"/versions/"+id;
async function serving(env){
 return latestServingVersion(await cf(env,deployments));
}
function appendEnv(env,key,value){
 if(!env.GITHUB_ENV)deny("GITHUB_ENV_REQUIRED");
 fs.appendFileSync(env.GITHUB_ENV,key+"="+value+"\n");
}
export async function preflight(env=process.env){
 ownerOnly(env);
 if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20||
    !env.PAYSTACK_LIVE_PILOT_SECRET_KEY||
    !env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET||
    !env.OWNER_DATABASE_URL)
   deny("PROTECTED_RELEASE_CREDENTIALS_MISSING");
 const original=await serving(env);
 if(!ID.test(original))deny("SERVING_VERSION_INVALID");
 const baseline=await cf(env,versionPath(original));
 validateOriginal(baseline);
 if(await serving(env)!==original)deny("SERVING_VERSION_CHANGED");
 appendEnv(env,"SCHOOL_ADMIN_RESET_ORIGINAL_VERSION",original);
 appendEnv(env,"SCHOOL_ADMIN_RESET_PREFLIGHT_PASSED","true");
 console.log("SCHOOL_ADMIN_RESET_ORIGINAL_EMAIL_ENABLED_LIVE_VERIFIED");
 return {ok:true,original,preflightOnly:true};
}
export function buildCandidateConfig(cfg,env){
 ownerOnly(env);
 if(env.SCHOOL_ADMIN_RESET_PREFLIGHT_PASSED!=="true"||
    env.SCHOOL_ADMIN_RESET_MIGRATION_PASSED!=="true")
    deny("PROTECTED_PREFLIGHT_OR_MIGRATION_REQUIRED");
 if(cfg?.vars?.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="false"||
    cfg?.vars?.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED==="true")
    deny("FROZEN_SOURCE_FEATURE_ALREADY_ACTIVE");
 const result=buildConfig(cfg,env);
 result.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED="true";
 result.vars.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED="true";
 if(result.workers_dev!==false||result.preview_urls!==false)
  deny("UNEXPECTED_PUBLIC_PREVIEW_ROUTE");
 return result;
}
export function upload(env=process.env,run=execFileSync){
 ownerOnly(env);
 const original=env.SCHOOL_ADMIN_RESET_ORIGINAL_VERSION;
 if(!ID.test(String(original||""))||
    env.SCHOOL_ADMIN_RESET_PREFLIGHT_PASSED!=="true"||
    env.SCHOOL_ADMIN_RESET_MIGRATION_PASSED!=="true"||
    !env.RUNNER_TEMP||!env.GITHUB_ENV)
   deny("PROTECTED_UPLOAD_GATES_MISSING");
 const root=path.resolve("candidate/worker");
 const cfg=JSON.parse(fs.readFileSync(path.join(root,"wrangler.jsonc"),"utf8"));
 const live=buildCandidateConfig(cfg,env);
 const tag="school-admin-reset-"+env.GITHUB_RUN_ID+"-"+String(env.GITHUB_RUN_ATTEMPT||"1");
 const secretFile=path.join(env.RUNNER_TEMP,"school-admin-reset-live-secrets.json");
 try{
  fs.writeFileSync(path.join(root,CONFIG),JSON.stringify(live,null,2)+"\n");
  fs.writeFileSync(secretFile,JSON.stringify({
   PAYSTACK_SECRET_KEY:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
   PAYSTACK_WEBHOOK_SECRET:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
  }),{mode:0o600});
  run("npx",["--yes","wrangler@4.151.3","versions","upload",
   "--config",CONFIG,"--env=","--strict","--keep-vars",
   "--secrets-file",secretFile,"--experimental-provision=false",
   "--experimental-auto-create=false","--tag",tag,
   "--message","Owner-protected self-service school password recovery, ZERO TRAFFIC"],{
    cwd:root,timeout:120000,stdio:["ignore","pipe","pipe"],env
  });
  const raw=run("npx",["--yes","wrangler@4.151.3","versions","list","--json"],{
   cwd:root,encoding:"utf8",timeout:60000,stdio:["ignore","pipe","pipe"],env
  });
  const candidate=findNewVersion(JSON.parse(raw),tag);
  if(candidate===original)deny("CANDIDATE_EQUALS_ORIGINAL");
  appendEnv(env,"SCHOOL_ADMIN_RESET_CANDIDATE_VERSION",candidate);
  console.log("SCHOOL_ADMIN_RESET_ZERO_TRAFFIC_CANDIDATE_UPLOADED");
  return {ok:true,trafficChanged:false};
 }finally{
  try{fs.unlinkSync(secretFile);}catch{}
  try{fs.unlinkSync(path.join(root,CONFIG));}catch{}
 }
}
export async function attest(env=process.env,{afterPromotion=false}={}){
 ownerOnly(env);
 const original=env.SCHOOL_ADMIN_RESET_ORIGINAL_VERSION;
 const candidate=env.SCHOOL_ADMIN_RESET_CANDIDATE_VERSION;
 if(!ID.test(String(original||""))||!ID.test(String(candidate||""))||
    original===candidate||env.SCHOOL_ADMIN_RESET_MIGRATION_PASSED!=="true")
  deny("VERSION_OR_MIGRATION_NOT_ATTESTED");
 const expected=afterPromotion?candidate:original;
 const first=await serving(env);
 if(first!==expected)deny("SERVING_BASELINE_DRIFT");
 const [before,after]=await Promise.all([
  cf(env,versionPath(original)),cf(env,versionPath(candidate))
 ]);
 compareResetMetadata(before,after);
 if(await serving(env)!==first)deny("CONCURRENT_RELEASE_DETECTED");
 console.log("SCHOOL_ADMIN_RESET_CANDIDATE_METADATA_PARITY_PASSED");
 return {ok:true,original,candidate,servingVersion:first};
}
function deploy(version,msg){
 execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
   version+"@100%","--name",WORKER,"--yes","--message",msg],{
    cwd:"candidate/worker",timeout:120000,
    stdio:["ignore","pipe","pipe"],env:process.env
 });
}
// The deployment version can reach 100% before every Cloudflare edge serves
// its code. Poll the new *capability*, not generic /health, which remains healthy
// on the old Worker and causes a false rollback during propagation.
export async function waitForResetCapability(
 fetcher=fetch,{sleep=ms=>new Promise(r=>setTimeout(r,ms)),attempts=16}={}
){
 if(!Number.isInteger(attempts)||attempts<1||attempts>24)
  deny("CAPABILITY_POLL_INVALID_ARGUMENTS");
 let last="CAPABILITY_NOT_READY";
 for(let n=0;n<attempts;n++){
  try{
   const r=await fetcher(TARGET+"/api/public/password-reset-capability",{
    method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
    headers:{"Cache-Control":"no-cache","Pragma":"no-cache"}
   });
   if(r.status===200){
    const body=await r.json().catch(()=>null);
    if(body?.ok===true&&body?.passwordResetEmailEnabled===true)
     return {ok:true,attempt:n+1};
    last="CAPABILITY_STILL_DISABLED";
   }else{
    // Unauthenticated read-only endpoint may initially return a route miss
    // from the previous 100% Worker during edge propagation.
    last="CAPABILITY_HTTP_"+String(r.status);
   }
  }catch{last="CAPABILITY_NETWORK_NOT_READY";}
  if(n<attempts-1)await sleep(2500);
 }
 deny("CAPABILITY_NOT_READY_"+last);
}
export async function postPromotionChecks(fetcher=fetch,options={}){
 const readiness=await waitForResetCapability(fetcher,options);
 const method={method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
  headers:{"Cache-Control":"no-cache"}};
 const webhook=await fetcher(TARGET+"/api/billing/paystack/webhook",method);
 if(webhook.status!==405)deny("PAYSTACK_WEBHOOK_METHOD_DRIFT");
 const ownerPage=await fetcher(TARGET+"/api/platform/notifications/email",method);
 if(![401,403].includes(ownerPage.status))deny("PROTECTED_EMAIL_LOG_PUBLIC");
 console.log("SCHOOL_ADMIN_RESET_SERVING_ENDPOINTS_VERIFIED");
 return {ok:true,capability:readiness,webhookMethodSafe:true,ownerAuditProtected:true};
}
export async function promote(env=process.env){
 ownerOnly(env);
 await attest(env);
 const original=env.SCHOOL_ADMIN_RESET_ORIGINAL_VERSION;
 const candidate=env.SCHOOL_ADMIN_RESET_CANDIDATE_VERSION;
 await promoteWithRollback({
  original,candidate,
  serving:()=>serving(env),
  promote:async id=>deploy(id,"Owner-protected school password recovery; live Paystack retained"),
  rollback:async id=>deploy(id,"Restore last verified email-enabled commercial Worker"),
  smoke:()=>verifyControlledPilotPublicApi(),
  afterPromotion:async()=>{
    await attest(env,{afterPromotion:true});
    try{await postPromotionChecks();}
    catch(e){
     // Log only stable release error codes, never response bodies or secrets.
     const raw=String(e?.message||"");
     const safe=/^SCHOOL_ADMIN_RESET_RELEASE_[A-Z0-9_]{5,100}$/.test(raw)
      ?raw:"SCHOOL_ADMIN_RESET_RELEASE_POST_PROMOTION_NETWORK_CHECK_FAILED";
     console.error("::error::"+safe);
     throw e;
    }
  }
 });
 console.log("SCHOOL_ADMIN_RESET_PRODUCTION_SERVING_100_PERCENT");
 console.log("Paystack, Resend, original tenant identity and rollback preserved; no customer email sent by release.");
 return {ok:true,rollbackAvailable:true,realEmailSent:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const mode=process.argv[2];
 try{
  if(mode==="preflight")await preflight();
  else if(mode==="upload")upload();
  else if(mode==="attest")await attest();
  else if(mode==="promote")await promote();
  else deny("UNKNOWN_COMMAND");
 }catch(e){
  console.error("::error::"+String(e?.message||"RELEASE_GATE_FAILED").slice(0,160));
  process.exitCode=1;
 }
}
