// Frozen current commercial Worker + exact reviewed platform-email files only.
// No wholesale main Worker deployment, payment call, or production mutation.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {preparePublic} from "./public-ghs-build-frozen-candidate.mjs";
const BASE_COMMERCIAL_SOURCE="326208096b4e1c64b5bfd5cba79688e89216cc7c";
const REQUIRED=[
 "worker/src/index.ts","worker/src/platform-routes.ts",
 "worker/src/subscription-billing.ts","worker/src/types.ts",
 "worker/wrangler.jsonc"
].sort();
function fail(code){throw Error("PLATFORM_EMAIL_BUILD_"+code);}
function git(where,...args){
 try{return execFileSync("git",args,{cwd:where,encoding:"utf8",
  stdio:["ignore","pipe","pipe"],timeout:25000}).trim();}
 catch{fail("GIT_BASE_UNAVAILABLE");}
}
export function buildEmailCandidate({sourceDir="source",candidateDir="candidate"}={}){
 const src=path.resolve(sourceDir),dst=path.resolve(candidateDir);
 preparePublic({sourceDir:src,candidateDir:dst});
 // The billing source remains EXACTLY the one accepted and published in
 // commercial release #10. Never incorporate unrelated main changes.
 for(const file of ["worker/src/subscription-billing.ts",
    "worker/src/applicant-onboarding.ts"]){
  const original=git(src,"show",BASE_COMMERCIAL_SOURCE+":"+file);
  const updated=fs.readFileSync(path.join(src,file),"utf8").trim();
  if(original!==updated)fail("PAYMENT_OR_APPLICANT_SOURCE_CHANGED");
 }
 for(const file of ["worker/src/index.ts","worker/src/platform-routes.ts"]){
  fs.copyFileSync(path.join(src,file),path.join(dst,file));
 }
 const service="worker/src/platform-email-notifications.ts";
 if(fs.existsSync(path.join(dst,service)))fail("EMAIL_MODULE_ALREADY_IN_FROZEN_TREE");
 fs.copyFileSync(path.join(src,service),path.join(dst,service));
 // The email-bearing Worker now also imports the guarded school-admin reset
 // module. Keep its opt-in off in frozen candidates and never alter billing.
 const resetModule="worker/src/school-password-reset.ts";
 if(fs.existsSync(path.join(dst,resetModule)))fail("RESET_MODULE_ALREADY_IN_FROZEN_TREE");
 fs.copyFileSync(path.join(src,resetModule),path.join(dst,resetModule));
 const index=fs.readFileSync(path.join(dst,"worker/src/index.ts"),"utf8");
 const platform=fs.readFileSync(path.join(dst,"worker/src/platform-routes.ts"),"utf8");
 const module=fs.readFileSync(path.join(dst,service),"utf8");
 if(!index.includes("dispatchPlatformEmails(env)")||
   !index.includes('PLATFORM_EMAIL_NOTIFICATIONS_ENABLED==="true"')||
   !platform.includes("/api/platform/notifications/email")||
   !platform.includes("retry_system_email_job")||
   !module.includes("claim_system_email_jobs")||
   !module.includes("finish_system_email_job")||
   !module.includes("edusentia-platform-email-"))
   fail("REVIEWED_EMAIL_GUARDS_MISSING");
 const configFile=path.join(dst,"worker/wrangler.jsonc");
 const cfg=JSON.parse(fs.readFileSync(configFile,"utf8"));
 // This unpromoted source must keep public checkout OFF until the protected
 // upload builds an identical commercial Live config with email ON.
 cfg.vars.PLATFORM_EMAIL_NOTIFICATIONS_ENABLED="false";
 fs.writeFileSync(configFile,JSON.stringify(cfg,null,2)+"\n");
 const changed=git(dst,"diff","--name-only","--","worker").split("\n").filter(Boolean).sort();
 const untracked=git(dst,"ls-files","--others","--exclude-standard","--","worker").split("\n")
  .filter(Boolean).sort();
 if(JSON.stringify(changed)!==JSON.stringify(REQUIRED)||
    JSON.stringify(untracked)!==JSON.stringify([service,resetModule].sort()))
  fail("UNRELATED_FROZEN_WORKER_SOURCE_DETECTED");
 return {ok:true,changed,untracked,source:BASE_COMMERCIAL_SOURCE,
  approvedTariffsPreserved:true,existingPublicCheckoutUnchanged:true,
  productionUpload:false,newEmailFeatureEnabled:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{const v=buildEmailCandidate({sourceDir:process.argv[2]||"source",
   candidateDir:process.argv[3]||"candidate"});
  console.log("PLATFORM_EMAIL_FROZEN_COMMERCE_CANDIDATE_READY_NO_CHARGE");
  console.log("Exact frozen approved billing and applicant source preserved; reviewed email overlay only.");
 }catch(e){console.error("::error::"+String(e?.message||"BUILD_FAILED").slice(0,140));process.exitCode=1;}
}
