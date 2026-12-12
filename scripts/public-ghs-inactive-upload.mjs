// Run only after all protected preflight and exact frozen-source checks pass.
// Upload a zero-traffic Live version; NEVER promote or initiate payment here.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import fs from "node:fs";
import path from "node:path";
import {ORIGINAL} from "./fec-gh2-promote-rollback.mjs";
import {HASH} from "./public-ghs-candidate-metadata.mjs";
const WORKER="edusentia-enterprise-neon-api";
function stop(code){throw Error("PUBLIC_GHS_UPLOAD_"+code);}
export function buildConfig(config,env){
 if(config?.name!==WORKER||
   config.r2_buckets?.[0]?.bucket_name!=="edusentia-enterprise-neon"||
   JSON.stringify(config.triggers?.crons)!==JSON.stringify(["*/5 * * * *","0 2 * * *"]))
   stop("TARGET_RESOURCE_CHANGED");
 const base={
  BILLING_CHECKOUT_ENABLED:"false",PAYSTACK_MODE:"disabled",
  PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
  PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
  PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled",
  SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true"
 };
 for(const [k,v] of Object.entries(base))
   if(config.vars?.[k]!==v)stop("DISABLED_CANDIDATE_FLAG_CHANGED_"+k);
 if(!/^sk_live_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_LIVE_PILOT_SECRET_KEY||""))||
    !/^whsec_[A-Za-z0-9_-]{8,}$/.test(String(env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET||"")))
   stop("PROTECTED_PROVIDER_SECRET_UNAVAILABLE");
 const c=structuredClone(config);
 c.routes=[{pattern:"api.edusentia.com",zone_name:"edusentia.com",
   custom_domain:true,enabled:true,previews_enabled:false}];
 // A zero-traffic public commercial candidate must NOT be exposed at any
 // Workers.dev or preview URL before the owner-approved 100% cutover.
 c.workers_dev=false;c.preview_urls=false;
 Object.assign(c.vars,{
   BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_MODE:"live",PAYSTACK_LIVE_APPROVED:"true",
   PAYSTACK_LIVE_PILOT_SCOPE:"disabled",PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",
   PAYSTACK_COMMERCIAL_RELEASE:"public-ghs-v1",
   PAYSTACK_COMMERCIAL_PILOT_ACCEPTED:"true",
   PAYSTACK_COMMERCIAL_PRICE_SHA256:HASH,
   PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
   PAYSTACK_WEBHOOK_DIAGNOSTIC_ENABLED:"false",
   PAYSTACK_WEBHOOK_DIAGNOSTIC_EXPIRES_AT:""
 });
 return c;
}
export function findNewVersion(versions,tag){
 const a=Array.isArray(versions)?versions:versions?.versions;
 const matches=a?.filter(v=>Object.values(v.annotations||{}).includes(tag))||[];
 if(matches.length!==1||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(matches[0]?.id)||
    matches[0].id===ORIGINAL)
   stop("UPLOADED_VERSION_IDENTITY_AMBIGUOUS");
 return matches[0].id;
}
export function requireOwnerUpload(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.PUBLIC_GHS_ACTION!=="AUTHORIZE_PERMANENT_PUBLIC_GHS_LIVE_RELEASE"||
    env.PUBLIC_GHS_PROVIDER_AUDIT_PASS!=="true"||
    env.PUBLIC_GHS_FINAL_FINANCE_ACCEPTANCE!=="true"||
    !/^[0-9]+$/.test(String(env.GITHUB_RUN_ID||"")))
   stop("OWNER_AND_FINANCE_PREFLIGHT_REQUIRED");
 return true;
}
export function uploadInactive(env=process.env,{run=execFileSync}={}){
 requireOwnerUpload(env);
 const root=path.resolve("candidate/worker");
 const cfg=JSON.parse(fs.readFileSync(path.join(root,"wrangler.jsonc"),"utf8"));
 const prepared=buildConfig(cfg,env);
 if(!env.RUNNER_TEMP||!env.GITHUB_ENV)stop("RUNNER_TEMP_MISSING");
 const secretsFile=path.join(env.RUNNER_TEMP,"public-ghs-live-secrets.json");
 const configFile=path.join(root,"wrangler-public-ghs-upload.jsonc");
 const tag="public-ghs-"+env.GITHUB_RUN_ID+"-"+String(env.GITHUB_RUN_ATTEMPT||"1");
 try{
   fs.writeFileSync(configFile,JSON.stringify(prepared,null,2)+"\n");
   fs.writeFileSync(secretsFile,JSON.stringify({
     PAYSTACK_SECRET_KEY:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
     PAYSTACK_WEBHOOK_SECRET:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
   }),{mode:0o600});
   run("npx",["--yes","wrangler@4.151.3","versions","upload",
     "--config","wrangler-public-ghs-upload.jsonc","--env=","--strict",
     "--keep-vars","--secrets-file",secretsFile,
     "--experimental-provision=false","--experimental-auto-create=false",
     "--tag",tag,"--message","Protected all-school GHS commercial candidate, ZERO TRAFFIC"],{
       cwd:root,timeout:120000,stdio:["ignore","pipe","pipe"],env
   });
   const raw=run("npx",["--yes","wrangler@4.151.3","versions","list","--json"],{
     cwd:root,encoding:"utf8",timeout:60000,stdio:["ignore","pipe","pipe"],env
   });
   const data=JSON.parse(raw);
   const id=findNewVersion(data,tag);
   fs.appendFileSync(env.GITHUB_ENV,"PUBLIC_GHS_CANDIDATE_VERSION="+id+"\n");
   console.log("PUBLIC_GHS_INACTIVE_VERSION_UPLOADED_NOT_SERVING");
   console.log("All six tariff digest pinned. Existing checkout-off Worker still requires an independent 100% check.");
   return {ok:true,candidate:id,servingChanged:false,paymentInitiated:false};
 }finally{
   try{fs.unlinkSync(secretsFile);}catch{}
 }
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{uploadInactive();}catch(e){
  console.error("::error::"+String(e?.message||"UNVERIFIED_UPLOAD").slice(0,140));
  process.exitCode=1;
 }
}