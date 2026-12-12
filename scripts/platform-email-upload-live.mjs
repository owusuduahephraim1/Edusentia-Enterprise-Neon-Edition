// Protected zero-traffic upload: preserve already-live public GHS billing,
// all existing school secrets, original routes/R2/cron, and safe rollback.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import fs from "node:fs";
import path from "node:path";
import {buildConfig,findNewVersion} from "./public-ghs-inactive-upload.mjs";
const WORKER="edusentia-enterprise-neon-api";
const ACTION="AUTHORIZE_PLATFORM_EMAIL_PRODUCTION_RELEASE";
function deny(code){throw Error("PLATFORM_EMAIL_UPLOAD_"+code);}
export function ownerScope(env){
 if(env.GITHUB_REPOSITORY!=="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"||
    env.GITHUB_ACTOR!=="owusuduahephraim1"||
    env.GITHUB_TRIGGERING_ACTOR!==env.GITHUB_ACTOR||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.PLATFORM_EMAIL_RELEASE_ACTION!==ACTION||
    env.PLATFORM_EMAIL_DB_MIGRATION_PASSED!=="true"||
    env.PLATFORM_EMAIL_COMMERCIAL_PREFLIGHT_PASSED!=="true"||
    !/^[0-9]+$/.test(String(env.GITHUB_RUN_ID||"")))
   deny("OWNER_PROTECTED_MIGRATION_AND_LIVE_PREFLIGHT_REQUIRED");
 return true;
}
export function buildEmailConfig(cfg,env){
 ownerScope(env);
 if(cfg?.name!==WORKER||
    cfg.vars?.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED!=="false")
   deny("SAFE_EMAIL_OFF_SOURCE_REQUIRED");
 const live=buildConfig(cfg,env);
 live.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED="true";
 if(live.vars.PAYSTACK_COMMERCIAL_RELEASE!=="public-ghs-v1"||
    live.vars.PAYSTACK_MODE!=="live"||
    live.vars.BILLING_CHECKOUT_ENABLED!=="true"||
    live.vars.PAYSTACK_LIVE_APPROVED!=="true"||
    live.preview_urls!==false||live.workers_dev!==false)
    deny("PUBLIC_COMMERCIAL_FLAG_DRIFT");
 return live;
}
export function uploadEmailVersion(env=process.env,{run=execFileSync}={}){
 ownerScope(env);
 if(!env.RUNNER_TEMP||!env.GITHUB_ENV)deny("RUN_CONTEXT_MISSING");
 const root=path.resolve("candidate/worker");
 const base=JSON.parse(fs.readFileSync(path.join(root,"wrangler.jsonc"),"utf8"));
 const cfg=buildEmailConfig(base,env);
 const file=path.join(root,"wrangler-platform-email-upload.jsonc");
 const secrets=path.join(env.RUNNER_TEMP,"platform-email-live-secrets.json");
 const tag="platform-email-production-"+env.GITHUB_RUN_ID+"-"+String(env.GITHUB_RUN_ATTEMPT||"1");
 try{
  fs.writeFileSync(file,JSON.stringify(cfg,null,2)+"\n");
  fs.writeFileSync(secrets,JSON.stringify({
    PAYSTACK_SECRET_KEY:env.PAYSTACK_LIVE_PILOT_SECRET_KEY,
    PAYSTACK_WEBHOOK_SECRET:env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET
  }),{mode:0o600});
  run("npx",["--yes","wrangler@4.151.3","versions","upload",
    "--config","wrangler-platform-email-upload.jsonc","--env=",
    "--strict","--keep-vars","--secrets-file",secrets,
    "--experimental-provision=false","--experimental-auto-create=false",
    "--tag",tag,"--message",
    "Protected platform email enhancement preserving permanent Paystack Live checkout, ZERO TRAFFIC"],{
      cwd:root,timeout:120000,stdio:["ignore","pipe","pipe"],env
    });
  const raw=run("npx",["--yes","wrangler@4.151.3","versions","list","--json"],{
    cwd:root,encoding:"utf8",timeout:60000,
    stdio:["ignore","pipe","pipe"],env
  });
  const id=findNewVersion(JSON.parse(raw),tag);
  fs.appendFileSync(env.GITHUB_ENV,"PLATFORM_EMAIL_CANDIDATE_VERSION="+id+"\n");
  console.log("PLATFORM_EMAIL_NEW_VERSION_UPLOADED_ZERO_TRAFFIC");
  console.log("Original permanent Paystack Live Worker still serving 100%; no customer charge.");
  return {ok:true,candidate:id,trafficChanged:false,paymentChanged:false};
 }finally{try{fs.unlinkSync(secrets);}catch{}}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{uploadEmailVersion();}
 catch(e){console.error("::error::"+String(e?.message||"UPLOAD_UNVERIFIED").slice(0,140));process.exitCode=1;}
}
