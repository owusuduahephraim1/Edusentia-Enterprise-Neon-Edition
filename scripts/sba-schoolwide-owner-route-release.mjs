// One-time protected repair of the universal SBA school-wide route.
// Nipe and Frihans universal RPCs are verified read-only before promotion.
// No student score, report, licence, payment, or tenant mutation.
// Frozen payment-enabled Worker plus the reviewed SBA route-only overlay.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {buildConfig,findNewVersion} from "./public-ghs-inactive-upload.mjs";
import {HASH} from "./public-ghs-candidate-metadata.mjs";
import {validateOriginal} from "./school-admin-reset-live-release.mjs";
import {resolveServing} from "./public-ghs-postrelease-audit.mjs";
import {promoteWithRollback} from "./fec-gh2-promote-rollback.mjs";

const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const WORKER="edusentia-enterprise-neon-api";
const ACTION="AUTHORIZE_SBA_SCHOOLWIDE_ROUTE_PRODUCTION_REPAIR";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const CONFIG="wrangler-workflow-free-sba-schoolwide-route-upload.jsonc";
const SOURCE="source",CANDIDATE="candidate",BASELINE="baseline";
const fail=x=>{throw Error("SBA_ROUTE_OWNER_RELEASE_"+x);};

export function ownerOnly(env){
 if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.SBA_SCHOOLWIDE_RELEASE_ACTION!==ACTION||
    !/^[0-9]+$/.test(String(env.GITHUB_RUN_ID||"")))
  fail("SOLE_OWNER_PROTECTED_MAIN_DISPATCH_REQUIRED");
 return true;
}
function append(name,value,env=process.env){
 if(!env.GITHUB_ENV)fail("GITHUB_ENV_MISSING");
 fs.appendFileSync(env.GITHUB_ENV,name+"="+value+"\n");
}
function shell(bin,args,{cwd=".",env=process.env,timeout=120000}={}){
 return execFileSync(bin,args,{cwd,timeout,env,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
}
function mapBindings(version){
 if(!version||!Array.isArray(version.bindings))fail("BINDING_DESCRIPTORS_MISSING");
 const m=new Map();
 for(const item of version.bindings){
  if(!item?.name||!item?.type||m.has(item.name))fail("BINDING_DUPLICATE_OR_INVALID");
  m.set(item.name,item);
 }
 return m;
}
export function attestUnchangedBindings(prior,next){
 const a=mapBindings(prior),b=mapBindings(next);
 if(a.size!==b.size)fail("BINDING_INVENTORY_CHANGED");
 for(const [key,old] of a){
  const newer=b.get(key);
  if(JSON.stringify(old)!==JSON.stringify(newer))fail("BINDING_OR_SECRET_DESCRIPTOR_CHANGED_"+key);
 }
 const required={
   BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",
   PAYSTACK_LIVE_APPROVED:"true",PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
   PAYSTACK_COMMERCIAL_PRICE_SHA256:HASH,
   PLATFORM_EMAIL_NOTIFICATIONS_ENABLED:"true",
   SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:"true"
 };
 for(const [k,v] of Object.entries(required)){
  if(a.get(k)?.type!=="plain_text"||a.get(k)?.text!==v)fail("EXISTING_LIVE_FLAG_UNEXPECTED_"+k);
 }
 for(const key of ["PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET","DATABASE_URL",
                   "SESSION_PEPPER","PROVISIONER_DATABASE_URL","RESEND_API_KEY"]){
  if(a.get(key)?.type!=="secret_text")fail("PROTECTED_SECRET_MISSING_"+key);
 }
 if(a.get("OBJECTS")?.type!=="r2_bucket"||
    a.get("OBJECTS")?.bucket_name!=="edusentia-enterprise-neon")
  fail("SCHOOL_R2_BINDING_CHANGED");
 return true;
}
export function buildCandidateConfig(config,env){
 ownerOnly(env);
 if(env.SBA_ROUTE_INITIAL_PREFLIGHT_PASSED!=="true"||
    env.SBA_ROUTE_INITIAL_SCHEMA_PASSED!=="true")fail("SCHEMA_AND_BASELINE_ATTESTATION_REQUIRED");
 const cfg=buildConfig(config,env);
 cfg.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED="true";
 cfg.vars.SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED="true";
 if(cfg.workers_dev!==false||cfg.preview_urls!==false)fail("PUBLIC_PREVIEW_UNSAFE");
 return cfg;
}
async function cf(env,route,fetcher=fetch){
 if(!/^[a-f0-9]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)fail("CLOUDFLARE_CREDENTIALS_REQUIRED");
 let result;
 try{
  const r=await fetcher("https://api.cloudflare.com/client/v4/accounts/"+
   env.CLOUDFLARE_ACCOUNT_ID+route,{method:"GET",redirect:"error",
   signal:AbortSignal.timeout(15000),
   headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"}});
  if(r.status!==200)fail("CLOUDFLARE_GET_HTTP_"+r.status);
  const j=await r.json();
  if(j.success!==true||j.result==null)fail("CLOUDFLARE_GET_RESPONSE_INVALID");
  result=j.result;
 }catch{fail("CLOUDFLARE_READ_FAILED");}
 return result;
}
const deployments="/workers/scripts/"+WORKER+"/deployments";
const versionPath=id=>"/workers/workers/"+WORKER+"/versions/"+id;
const getServing=async env=>resolveServing(await cf(env,deployments));
export async function preflight(env=process.env){
 ownerOnly(env);
 if(!env.OWNER_DATABASE_URL||!env.PAYSTACK_LIVE_PILOT_SECRET_KEY||
    !env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET)fail("PROTECTED_RELEASE_SECRETS_MISSING");
 const live=await getServing(env);
 if(!UUID.test(live.versionId))fail("LIVE_VERSION_UNKNOWN");
 if(live.versionId!=="54c26be6-8a0d-40b1-afcd-2f749ef40d84")
   fail("UNREVIEWED_SERVING_WORKER_VERSION");
 const descriptor=await cf(env,versionPath(live.versionId));
 validateOriginal(descriptor);
 // Refuse an incomplete existing live app. This is an additive price-only change.
 attestUnchangedBindings(descriptor,descriptor);
 const confirm=await getServing(env);
 if(confirm.versionId!==live.versionId||confirm.deploymentId!==live.deploymentId)
   fail("CONCURRENT_PRODUCTION_DEPLOYMENT");
 append("SBA_ROUTE_LIVE_ORIGINAL",live.versionId,env);
 append("SBA_ROUTE_INITIAL_PREFLIGHT_PASSED","true",env);
 console.log("SBA_ROUTE_EXISTING_PUBLIC_CHECKOUT_EMAIL_RESET_SERVING_100PCT_ATTESTED");
 return {ok:true,previous:live.versionId};
}
export function build(env=process.env){
 ownerOnly(env);
 if(env.SBA_ROUTE_INITIAL_PREFLIGHT_PASSED!=="true"||
    env.SBA_ROUTE_INITIAL_SCHEMA_PASSED!=="true")fail("INITIAL_GATES_NOT_PASSED");
 return buildReviewedRouteCandidate();
}
/// No credentials, deployment or production database access. Rebuilds the
/// exact approved commerce+pricing candidate with the SBA route-only delta.
export function buildReviewedRouteCandidate(){
 buildFrozenCandidate();
 const src=fs.readFileSync(path.join(SOURCE,"worker/src/sba-scores.ts"),"utf8");
 const old=fs.readFileSync(path.join(CANDIDATE,"worker/src/sba-scores.ts"),"utf8");
 if(src===old ||
   !src.includes('["/api/sba/school-standardize","school_standardize"]') ||
   !src.includes("public.sba_standardize_school_scopes") ||
   !src.includes("public.sba_standardize_nis_approved_scopes") ||
   !src.includes("ctx.assuranceLevel<2") ||
   !src.includes("tenantTx<any[]>(sql,ctx") ||
   !src.includes("payload.expected_fingerprint"))
   fail("UNREVIEWED_SBA_MODULE");
 fs.copyFileSync(path.join(SOURCE,"worker/src/sba-scores.ts"),
   path.join(CANDIDATE,"worker/src/sba-scores.ts"));
 const changed=shell("git",["-C",CANDIDATE,"diff","--name-only","--","worker"])
   .split("\n").filter(Boolean).sort();
 const expected=[
   "worker/src/index.ts","worker/src/platform-routes.ts",
   "worker/src/sba-scores.ts","worker/src/subscription-billing.ts",
   "worker/src/types.ts","worker/wrangler.jsonc"
 ].sort();
 if(JSON.stringify(changed)!==JSON.stringify(expected))
   fail("CANDIDATE_UNREVIEWED_WORKER_DIFF");
 console.log("SBA_SCHOOLWIDE_FROZEN_PAYMENT_ENABLED_CANDIDATE_READY");
 return {ok:true};
}
// Safe to run with synthetic PR checkout references: never reads protected
// credentials, accesses Cloudflare, changes sba-schoolwide-route or uploads/deploys.
export function buildFrozenCandidate(){
 const prior=shell("git",["-C",BASELINE,"rev-parse","HEAD"]);
 if(prior!=="832bda7638826700313c18996e1357ca3efa62f5")
    fail("FROZEN_BEFORE_CHANGE_SOURCE_SHA_CHANGED");
 const original=shell("git",["-C",BASELINE,"show",
  "326208096b4e1c64b5bfd5cba79688e89216cc7c:worker/src/subscription-billing.ts"]);
 const base=fs.readFileSync(path.join(BASELINE,"worker/src/subscription-billing.ts"),"utf8").trim();
 if(original!==base)fail("PREVIOUS_COMMERCE_SOURCE_CHANGED");
 shell("node",[path.join(BASELINE,"scripts/platform-email-build-live-candidate.mjs"),BASELINE,CANDIDATE]);
 const before=fs.readFileSync(path.join(CANDIDATE,"worker/src/subscription-billing.ts"),"utf8");
 if(before===fs.readFileSync(path.join(SOURCE,"worker/src/subscription-billing.ts"),"utf8"))
    fail("BILLING_OVERLAY_ALREADY_PRESENT");
 fs.copyFileSync(path.join(SOURCE,"worker/src/subscription-billing.ts"),
   path.join(CANDIDATE,"worker/src/subscription-billing.ts"));
 // Check that the only delta from the previously certified email/reset candidate
 // is the billing module, never app auth, signature, school storage or secrets.
 const changed=shell("git",["-C",CANDIDATE,"diff","--name-only","--","worker"])
    .split("\n").filter(Boolean).sort();
 const expected=[
   "worker/src/index.ts","worker/src/platform-routes.ts",
   "worker/src/subscription-billing.ts","worker/src/types.ts","worker/wrangler.jsonc"
 ].sort();
 if(JSON.stringify(changed)!==JSON.stringify(expected))fail("FROZEN_SOURCE_DELTA_UNEXPECTED");
 console.log("SBA_ROUTE_FROZEN_COMMERCIAL_EMAIL_RESET_BASELINE_WITH_BILLING_ONLY_OVERLAY_READY");
 return {ok:true,previouslyLiveCommercePreserved:true};
}
export async function upload(env=process.env,{run=execFileSync}={}){
 ownerOnly(env);
 if(env.SBA_ROUTE_INITIAL_SCHEMA_PASSED!=="true"||
    env.SBA_ROUTE_INITIAL_PREFLIGHT_PASSED!=="true"||
    !UUID.test(String(env.SBA_ROUTE_LIVE_ORIGINAL||""))||
    !env.RUNNER_TEMP||!env.GITHUB_ENV)fail("INITIAL_RELEASE_GATES_NOT_COMPLETE");
 const cfg=JSON.parse(fs.readFileSync(path.join(CANDIDATE,"worker/wrangler.jsonc"),"utf8"));
 const built=buildCandidateConfig(cfg,env),root=path.resolve(CANDIDATE,"worker");
 const file=path.join(root,CONFIG),secret=path.join(env.RUNNER_TEMP,"sba-schoolwide-route-live-secrets.json");
 const tag="workflow-free-sba-schoolwide-route-"+env.GITHUB_RUN_ID+"-"+(env.GITHUB_RUN_ATTEMPT||"1");
 try{
  fs.writeFileSync(file,JSON.stringify(built,null,2)+"\n");
  fs.writeFileSync(secret,JSON.stringify({
   PAYSTACK_SECRET_KEY:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
   PAYSTACK_WEBHOOK_SECRET:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
  }),{mode:0o600});
  run("npx",["--yes","wrangler@4.151.3","versions","upload",
    "--config",CONFIG,"--env=","--strict","--keep-vars","--secrets-file",secret,
    "--experimental-provision=false","--experimental-auto-create=false",
    "--tag",tag,"--message","School-wide SBA route repair, existing Paystack Live preserved, ZERO TRAFFIC"],{
      cwd:root,timeout:120000,stdio:["ignore","pipe","pipe"],env});
  const versions=run("npx",["--yes","wrangler@4.151.3","versions","list","--json"],{
      cwd:root,timeout:60000,stdio:["ignore","pipe","pipe"],encoding:"utf8",env});
  const id=findNewVersion(JSON.parse(versions),tag);
  if(id===env.SBA_ROUTE_LIVE_ORIGINAL)fail("CANDIDATE_EQUALS_ORIGINAL");
  append("SBA_ROUTE_LIVE_CANDIDATE",id,env);
  console.log("SBA_ROUTE_INITIAL_ZERO_TRAFFIC_CANDIDATE_READY");
  return {ok:true,version:id};
 }finally{
  try{fs.unlinkSync(secret);}catch{}
  try{fs.unlinkSync(file);}catch{}
 }
}
export async function attest(env=process.env,{afterPromotion=false}={}){
 ownerOnly(env);
 const before=String(env.SBA_ROUTE_LIVE_ORIGINAL||""),
       after=String(env.SBA_ROUTE_LIVE_CANDIDATE||"");
 if(!UUID.test(before)||!UUID.test(after)||before===after||
    env.SBA_ROUTE_INITIAL_SCHEMA_PASSED!=="true")fail("CANDIDATE_UNATTESTED");
 const serving=await getServing(env);
 if(serving.versionId!==(afterPromotion?after:before))fail("SERVING_VERSION_CHANGED");
 const [prior,candidate]=await Promise.all([
   cf(env,versionPath(before)),cf(env,versionPath(after))]);
 attestUnchangedBindings(prior,candidate);
 const final=await getServing(env);
 if(final.versionId!==serving.versionId||final.deploymentId!==serving.deploymentId)
   fail("CONCURRENT_WORKER_DEPLOYMENT");
 console.log("SBA_ROUTE_LIVE_BINDINGS_SECRET_DESCRIPTORS_R2_AND_PAYSTACK_UNCHANGED");
 return {ok:true};
}
function deploy(version,message){
 execFileSync("npx",["--yes","wrangler@4.151.3","versions","deploy",
   version+"@100%","--name",WORKER,"--yes","--message",message],{
    cwd:path.join(CANDIDATE,"worker"),timeout:120000,
    stdio:["ignore","pipe","pipe"],env:process.env
 });
}
async function verifySchoolwideProtectedRoute(fetcher=fetch){
 const r=await fetcher("https://api.edusentia.com/api/sba/school-standardize",{
   method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
   headers:{"Content-Type":"application/json","Origin":"https://app.edusentia.com"},
   body:JSON.stringify({action:"preview",
     term_id:"76b04d5e-175d-40ef-90b3-9f55c8c4d0e6"})
 });
 if(![401,403].includes(r.status))
   fail("UNIVERSAL_SBA_ENDPOINT_UNAVAILABLE_OR_UNPROTECTED");
}
async function negative(fetcher=fetch){
 for(const [pathname,statuses] of [
   ["/api/billing/paystack/webhook",[405]],
   ["/api/platform/billing/overview",[401,403]],
   ["/api/platform/billing/prices/activate",[401,403,404,405]]
 ]){
  const r=await fetcher("https://api.edusentia.com"+pathname,{
    method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
    headers:{"Cache-Control":"no-cache"}});
  if(!statuses.includes(r.status))fail("ANONYMOUS_ROUTE_GUARD_UNSAFE_"+pathname.replaceAll("/","_"));
 }
}
export async function promote(env=process.env){
 ownerOnly(env);
 await attest(env);
 const candidate=env.SBA_ROUTE_LIVE_CANDIDATE,original=env.SBA_ROUTE_LIVE_ORIGINAL;
 const report=await promoteWithRollback({
  candidate,original,
  serving:async()=>(await getServing(env)).versionId,
  promote:async id=>deploy(id,"Owner-approved SBA school-wide route; Paystack Live preserved"),
  rollback:async id=>deploy(id,"Restore previously serving Paystack Live sba-schoolwide-route Worker"),
  smoke:async()=>{
    const r=await fetch("https://api.edusentia.com/api/health",
      {redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Cache-Control":"no-cache"}});
    if(r.status!==200||(await r.json().catch(()=>null))?.ok!==true)fail("PRODUCTION_API_UNHEALTHY");
  },
  afterPromotion:async()=>{await attest(env,{afterPromotion:true});await negative();await verifySchoolwideProtectedRoute();}
 });
 console.log("WORKFLOW_FREE_GHS_SBA_ROUTE_PRODUCTION_WORKER_100_PERCENT_DEPLOYED");
 console.log("No payment, licence, student score, report or tenant record was modified.");
 return report;
}
const command=process.argv[2];
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]&&command){
 try{
  const actions={preflight,build,upload,attest,promote};
  if(!(command in actions))fail("UNKNOWN_COMMAND");
  await actions[command]();
 }catch(e){
  console.error("::error::"+String(e?.message||"SBA_ROUTE_RELEASE_FAILED").slice(0,170));
  process.exitCode=1;
 }
}
