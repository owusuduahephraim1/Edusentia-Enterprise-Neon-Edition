// Construct a NO-CHARGE FEC payment candidate locally from the exact frozen
// Worker source used for the successful first-applicant rollout.
// Never uploads code, changes traffic, enables checkout or writes Neon.
import fs from "node:fs";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {scopedApplicant} from "./controlled-applicant-pilot.mjs";

export const FROZEN_SOURCE="a99447274d9ddabd3a925049c6926878c095fe02";
export const FROZEN_WORKER_TREE="46e97c37fccb566f34fe2a9997e7cdd86ea71231";
export const FEC_REGISTRATION="86857f8a-f3d4-4335-9d0c-efd45111ae21";
export const BASELINE_VERSION="80d5bb58-0f65-4818-8832-0a0c962b24ca";
export const EXPECTED_FILES=[
  "worker/src/applicant-onboarding.ts",
  "worker/src/subscription-billing.ts",
  "worker/src/types.ts",
  "worker/wrangler.jsonc"
].sort();

function fail(code){throw Error("FEC_FROZEN_CANDIDATE_"+code);}
function git(cwd,...args){
 try{return execFileSync("git",args,{cwd,encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:20000}).trim();}
 catch{fail("GIT_IDENTITY_UNAVAILABLE");}
}
export function candidateSourceInvariant(c){
 if(c?.name!=="edusentia-enterprise-neon-api"||
    c?.r2_buckets?.[0]?.binding!=="OBJECTS"||
    c?.r2_buckets?.[0]?.bucket_name!=="edusentia-enterprise-neon"||
    JSON.stringify(c?.triggers?.crons)!==JSON.stringify(["*/5 * * * *","0 2 * * * *"]))
     fail("ORIGINAL_RESOURCES_DRIFT");
 for(const [name,expected] of Object.entries({
   PAYSTACK_MODE:"disabled",BILLING_CHECKOUT_ENABLED:"false",
   PAYSTACK_LIVE_APPROVED:"false",PAYSTACK_LIVE_PILOT_SCOPE:"disabled",
   PAYSTACK_LIVE_PILOT_EXPIRES_AT:"",PAYSTACK_WEBHOOK_SIGNING_MODE:"disabled"
 })){
  if(c?.vars?.[name]!==expected)fail("UNEXPECTED_PAYMENT_FLAG_"+name);
 }
 return true;
}
export function prepare({sourceDir=".",candidateDir="."}={}){
 const src=path.resolve(sourceDir),dst=path.resolve(candidateDir);
 if(src===dst)fail("SOURCE_AND_FROZEN_CANDIDATE_OVERLAP");
 if(git(dst,"rev-parse","HEAD")!==FROZEN_SOURCE||
    git(dst,"rev-parse","HEAD:worker")!==FROZEN_WORKER_TREE)
   fail("FROZEN_BASE_CHANGED");
 if(!fs.existsSync(path.join(src,"worker/src/subscription-billing.ts"))||
    !fs.existsSync(path.join(src,"worker/src/types.ts")))
   fail("BILLING_OVERLAY_MISSING");
 const applicant=path.join(dst,"worker/src/applicant-onboarding.ts");
 fs.writeFileSync(applicant,scopedApplicant(fs.readFileSync(applicant,"utf8"),FEC_REGISTRATION));
 const cfgFile=path.join(dst,"worker/wrangler.jsonc");
 const cfg=JSON.parse(fs.readFileSync(cfgFile,"utf8"));
 candidateSourceInvariant(cfg);
 // Recreate the applicant + school-access flags of the deployed protected
 // one-applicant version, but preserve *every* checkout flag disabled.
 Object.assign(cfg.vars,{SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true"});
 fs.writeFileSync(cfgFile,JSON.stringify(cfg,null,2)+"\n");
 for(const f of ["worker/src/subscription-billing.ts","worker/src/types.ts"])
   fs.copyFileSync(path.join(src,f),path.join(dst,f));
 const after=JSON.parse(fs.readFileSync(cfgFile,"utf8"));
 candidateSourceInvariant(after);
 if(after.vars.SCHOOL_APPLICANT_LOGIN_ENABLED!=="true"||
    after.vars.SCHOOL_ACCESS_GATE_ENABLED!=="true")
   fail("APPLICANT_OR_ACCESS_NOT_PRESERVED");
 const payment=fs.readFileSync(path.join(dst,"worker/src/subscription-billing.ts"),"utf8");
 if(!payment.includes('fec-starter-term-ghs2-v1')||
    !payment.includes('00000000-0000-4000-8000-000000000028')||
    !payment.includes('nis-enterprise-term-ghs2-v1'))
   fail("TENANT_ISOLATED_PAYMENT_OVERLAY_MISSING");
 for(const name of ["student_public_aliases","student_public_alias_sequences"]){
  const paths=["worker/src/index.ts","worker/src/routes.ts","worker/src/tenant-db.ts"];
  if(paths.some(x=>fs.existsSync(path.join(dst,x))&&
      fs.readFileSync(path.join(dst,x),"utf8").includes(name)))
    fail("UNRELEASED_STUDENT_ALIAS_SOURCE");
 }
 const files=git(dst,"diff","--name-only","--","worker").split("\n").filter(Boolean).sort();
 if(JSON.stringify(files)!==JSON.stringify(EXPECTED_FILES))
   fail("UNREVIEWED_WORKER_FILES_CHANGED");
 console.log("FEC_FROZEN_NO_CHARGE_CANDIDATE_READY");
 console.log("Frozen source commit, Applicant scoped patch, production R2/crons and 4-file diff: PASS");
 console.log("Payment remains disabled; candidate is NOT live; source-bundle parity still requires protected attestation.");
 return {ok:true,files,base:FROZEN_SOURCE,servingVersion:BASELINE_VERSION,
   checkoutDisabled:true,cloudflareUpload:false,paymentInitiated:false};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{prepare({sourceDir:process.argv[2]||"source",
    candidateDir:process.argv[3]||"candidate"});}
 catch(e){console.error(String(e?.message||"FEC_FROZEN_CANDIDATE_REFUSED").slice(0,155));process.exitCode=1;}
}
