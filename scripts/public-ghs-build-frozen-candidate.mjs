// Build the all-school public applicant + billing candidate from the exact
// pinned production Worker source. NO Cloudflare upload or Paystack request.
// The FEC-only applicant patch is intentionally NOT carried into public launch.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {FROZEN_SOURCE,FROZEN_WORKER_TREE,BASELINE_VERSION,
  candidateSourceInvariant} from "./frihands-gh2-build-frozen-candidate.mjs";
export const EXPECTED_PUBLIC_FILES=[
  "worker/src/applicant-onboarding.ts",
  "worker/src/subscription-billing.ts",
  "worker/src/types.ts",
  "worker/wrangler.jsonc"
].sort();
const REQUIRED_HASH="68cb40f8fc1521b1492dfa27195cded447256d7194e844c164753aa604f96b5a";
function fail(code){throw Error("PUBLIC_GHS_FROZEN_"+code);}
function git(cwd,...args){
 try{return execFileSync("git",args,{cwd,encoding:"utf8",
  stdio:["ignore","pipe","pipe"],timeout:20000}).trim();}
 catch{fail("GIT_READ_FAILED");}
}
export function assertApprovedSourcePricing(code){
 if(!code.includes("approvedCommercialPrices(env,sql)")||
    !code.includes("PAYSTACK_COMMERCIAL_PRICE_SHA256")||
    !code.includes("commercial_tenant_not_ready")||
    !code.includes("assertPaidOrderStillSettled(env,sql,orderId)")||
    !code.includes("FEC_PILOT_ORDER_KEY"))
   fail("COMMERCIAL_BILLING_GUARDS_MISSING");
 return true;
}
export function preparePublic({sourceDir="source",candidateDir="candidate"}={}){
 const src=path.resolve(sourceDir),dst=path.resolve(candidateDir);
 if(src===dst)fail("SOURCE_OVERLAP");
 if(git(dst,"rev-parse","HEAD")!==FROZEN_SOURCE||
    git(dst,"rev-parse","HEAD:worker")!==FROZEN_WORKER_TREE)
   fail("UNEXPECTED_FROZEN_BASE");
 const cfgFile=path.join(dst,"worker/wrangler.jsonc");
 const cfg=JSON.parse(fs.readFileSync(cfgFile,"utf8"));
 candidateSourceInvariant(cfg);
 for(const f of ["worker/src/applicant-onboarding.ts",
    "worker/src/subscription-billing.ts","worker/src/types.ts"]){
   const input=path.join(src,f),output=path.join(dst,f);
   if(!fs.existsSync(input)||!fs.existsSync(output))fail("SOURCE_FILE_MISSING");
   fs.copyFileSync(input,output);
 }
 const applicant=fs.readFileSync(path.join(dst,"worker/src/applicant-onboarding.ts"),"utf8");
 // Unlike FEC pilot: public school registration must enter verified applicant
 // onboarding. Never fall back to unverified legacy school intake.
 if(!applicant.includes('if(method==="POST"&&path==="/api/public/school-registration")')||
    !applicant.includes("sendVerification(env,email,school,token,id)")||
    !applicant.includes("SCHOOL_ACCESS_GATE_ENABLED")||
    applicant.includes('if(path==="/api/public/school-registration")return null;'))
   fail("PUBLIC_APPLICANT_FLOW_UNVERIFIED");
 assertApprovedSourcePricing(fs.readFileSync(path.join(dst,"worker/src/subscription-billing.ts"),"utf8"));
 Object.assign(cfg.vars,{
   SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
   SCHOOL_ACCESS_GATE_ENABLED:"true"
 });
 fs.writeFileSync(cfgFile,JSON.stringify(cfg,null,2)+"\n");
 candidateSourceInvariant(cfg);
 if(cfg.vars.BILLING_CHECKOUT_ENABLED!=="false"||
    cfg.vars.PAYSTACK_MODE!=="disabled"||
    cfg.vars.PAYSTACK_LIVE_APPROVED!=="false")
   fail("PUBLIC_BILLING_ALREADY_ENABLED");
 const changed=git(dst,"diff","--name-only","--","worker").split("\n")
  .filter(Boolean).sort();
 if(JSON.stringify(changed)!==JSON.stringify(EXPECTED_PUBLIC_FILES))
   fail("UNREVIEWED_WORKER_CHANGES");
 for(const pathName of ["worker/src/index.ts","worker/src/routes.ts","worker/src/tenant-db.ts"]){
   const body=fs.readFileSync(path.join(dst,pathName),"utf8");
   for(const forbidden of ["student_public_aliases","student_public_alias_sequences"]){
     if(body.includes(forbidden))fail("UNRELEASED_STUDENT_ALIAS_SOURCE");
   }
 }
 return {ok:true,base:FROZEN_SOURCE,originalServing:BASELINE_VERSION,
   changed,checkoutEnabled:false,publicPriceDigest:REQUIRED_HASH,
   paymentInitiated:false,cloudflareUpload:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
  const r=preparePublic({sourceDir:process.argv[2]||"source",
    candidateDir:process.argv[3]||"candidate"});
  console.log("PUBLIC_GHS_FROZEN_CANDIDATE_READY_NO_CHARGE");
  console.log("Original protected production base and exact four-file overlay: PASS");
  console.log("Public verified school registration, access gate, commercial pricing guards: PASS");
  console.log("Checkout stays DISABLED until protected inactive-version upload + promotion.");
 }catch(e){console.error("::error::"+String(e?.message||"FAILED").slice(0,145));process.exitCode=1;}
}