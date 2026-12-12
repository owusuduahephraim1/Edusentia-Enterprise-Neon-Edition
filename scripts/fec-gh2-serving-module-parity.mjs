// Read-only source identity gate for the exact FEC26 applicant baseline.
// Before ANY payment rollout, ensure locally reconstructed frozen version's
// JavaScript bytes match at least one authenticated Cloudflare serving module.
// Do not write or log Worker source, protected settings, or credentials.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {scopedApplicant} from "./controlled-applicant-pilot.mjs";
import {FROZEN_SOURCE,FROZEN_WORKER_TREE,FEC_REGISTRATION,BASELINE_VERSION,
 candidateSourceInvariant} from "./frihands-gh2-build-frozen-candidate.mjs";
import {execFileSync} from "node:child_process";
import path from "node:path";
export const EXPECTED_ACCOUNT_WORKER="edusentia-enterprise-neon-api";
export const FEC_BASELINE_ACTION="VERIFY_FEC_GH2_EXACT_SOURCE_PARITY";
const URL_ROOT="https://api.cloudflare.com/client/v4/accounts/";
function fail(reason){throw Error("FEC_SOURCE_PARITY_"+reason);}
function sha(data){return createHash("sha256").update(data).digest("hex");}
export function inspectSourceReconstruction({srcDir="frozen-baseline"}={}){
 const dir=path.resolve(srcDir);
 const git=(...args)=>{try{return execFileSync("git",args,{cwd:dir,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();}
 catch{fail("FROZEN_GIT_UNAVAILABLE");}};
 if(git("rev-parse","HEAD")!==FROZEN_SOURCE||
   git("rev-parse","HEAD:worker")!==FROZEN_WORKER_TREE)
   fail("FROZEN_WORKER_SOURCE_CHANGED");
 const applicant=path.join(dir,"worker/src/applicant-onboarding.ts");
 fs.writeFileSync(applicant,scopedApplicant(fs.readFileSync(applicant,"utf8"),FEC_REGISTRATION));
 const cfg=path.join(dir,"worker/wrangler.jsonc");
 const data=JSON.parse(fs.readFileSync(cfg,"utf8"));
 candidateSourceInvariant(data);
 Object.assign(data.vars,{SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true"});
 fs.writeFileSync(cfg,JSON.stringify(data,null,2)+"\n");
 const changed=git("diff","--name-only","--","worker").split("\n").filter(Boolean).sort();
 if(JSON.stringify(changed)!==JSON.stringify(["worker/src/applicant-onboarding.ts","worker/wrangler.jsonc"]))
   fail("UNEXPECTED_BASELINE_OVERLAY");
 return true;
}
export function sourceMatchesServing({localCode,modules}){
 if(typeof localCode!=="string"||localCode.length<10000||
   !Array.isArray(modules)||modules.length===0)
   fail("SOURCE_MODULES_NOT_RETRIEVED");
 const localHash=sha(Buffer.from(localCode,"utf8"));
 const matches=modules.filter(m=>{
   const kind=String(m.content_type||m.type||"").toLowerCase();
   const name=String(m.name||"");
   if(!(kind.includes("javascript")||kind.includes("esmodule")||name.endsWith(".js")))return false;
   const code=m.content??m.code;
   if(typeof code!=="string")return false;
   // Cloudflare can represent module bytes as raw UTF-8 or base64.
   const decoded=m.encoding==="base64"?
      Buffer.from(code,"base64"):Buffer.from(code,"utf8");
   return sha(decoded)===localHash;
 });
 if(matches.length!==1)fail("FROZEN_BUNDLE_DIFFERS_FROM_SERVING");
 return {match:true,moduleCount:modules.length};
}
export async function verifyServingSource(env=process.env,{fetcher=fetch,localCode}={}){
 if(!/^[a-f\d]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
   fail("CLOUDFLARE_CREDENTIALS_MISSING");
 if(typeof localCode!=="string")fail("LOCAL_BUNDLE_MISSING");
 const url=URL_ROOT+env.CLOUDFLARE_ACCOUNT_ID+
    "/workers/workers/"+EXPECTED_ACCOUNT_WORKER+"/versions/"+BASELINE_VERSION+"?include=modules";
 let response;
 try{response=await fetcher(url,{method:"GET",redirect:"error",
   headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN,Accept:"application/json"},
   signal:AbortSignal.timeout(20000)});}
 catch{fail("CLOUDFLARE_VERSION_CONTENT_READ_FAILED");}
 if(!response?.ok)fail("CLOUDFLARE_VERSION_CONTENT_HTTP_"+String(response?.status||"UNKNOWN"));
 let obj;
 try{obj=await response.json();}catch{fail("CLOUDFLARE_VERSION_CONTENT_UNPARSEABLE");}
 if(obj?.success!==true||obj?.result?.id!==BASELINE_VERSION)
   fail("CLOUDFLARE_VERSION_IDENTITY_MISMATCH");
 const {match,moduleCount}=sourceMatchesServing({localCode,modules:obj.result.modules});
 return {verified:match,version:BASELINE_VERSION,moduleCount};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 try{
   const jsDir=process.env.FEC_FROZEN_BASELINE_DIR;
   if(!jsDir)fail("DRYRUN_OUTPUT_NOT_CONFIGURED");
   const choices=fs.readdirSync(jsDir).filter(x=>x.endsWith(".js"));
   if(choices.length!==1)fail("DRYRUN_MAIN_MODULE_AMBIGUOUS");
   const localCode=fs.readFileSync(path.join(jsDir,choices[0]),"utf8");
   const r=await verifyServingSource(process.env,{localCode});
   if(!r.verified)fail("NOT_VERIFIED");
   console.log("FEC_SOURCE_PARITY_VERIFIED");
   console.log("Frozen reconstructed applicant module SHA256 matches the exact 100% serving Worker module; version "+r.version);
 }catch(e){
   console.error("::error::"+String(e?.message||"FEC_SOURCE_PARITY_UNVERIFIED").slice(0,140));
   process.exitCode=1;
 }
}
