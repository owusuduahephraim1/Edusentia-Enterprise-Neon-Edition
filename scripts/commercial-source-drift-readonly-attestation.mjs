// Read-only source provenance for the frozen commercial release guard.
// Inspects only committed public source. Never queries Cloudflare, Paystack,
// Neon, tokens, prices, customers, or service configuration from the network.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";

const FILES=Object.freeze([
  "worker/src/subscription-billing.ts",
  "worker/src/applicant-onboarding.ts"
]);
const RELEASE_BUILDER="scripts/platform-email-build-live-candidate.mjs";
const SNAPSHOT=Object.freeze({files:FILES,releaseBuilder:RELEASE_BUILDER});

function git(repo,...args){
  return execFileSync("git",args,{cwd:repo,encoding:"utf8",
    stdio:["ignore","pipe","pipe"],timeout:15000,maxBuffer:16*1024*1024});
}
function digest(text){return createHash("sha256").update(text,"utf8").digest("hex");}
function normalize(code){return String(code).trim();}
function declaredPin(builder){
  const matches=[...builder.matchAll(/const BASE_COMMERCIAL_SOURCE="([a-f0-9]{40})";/g)];
  if(matches.length!==1)throw Error("FROZEN_RELEASE_BASELINE_NOT_EXPLICIT");
  return matches[0][1];
}
export function attest(root="."){
  const path=resolve(root),builder=readFileSync(join(path,RELEASE_BUILDER),"utf8");
  const pin=declaredPin(builder);
  const head=git(path,"rev-parse","HEAD").trim();
  const committed=git(path,"show","HEAD:"+RELEASE_BUILDER);
  if(committed!==builder)throw Error("WORKTREE_RELEASE_BUILDER_MODIFIED");
  const entries=FILES.map(file=>{
    const base=normalize(git(path,"show",pin+":"+file));
    const current=normalize(readFileSync(join(path,file),"utf8"));
    const headCommitted=normalize(git(path,"show","HEAD:"+file));
    if(current!==headCommitted)throw Error("WORKTREE_PROTECTED_MODULE_MODIFIED");
    return {file,approvedBaselineSha256:digest(base),candidateSha256:digest(current),
      exactMatch:base===current};
  });
  // Conservative on purpose. Matching source is only ONE release requirement;
  // a source mismatch is never silently re-baselined or allowed to deploy.
  const matches=entries.every(x=>x.exactMatch);
  return {kind:"READ_ONLY_COMMERCIAL_SOURCE_ATTESTATION",sourceCommit:head,pinnedCommercialCommit:pin,
    files:entries,sourceMatchesFrozenBaseline:matches,
    disposition:matches?"SOURCE_IDENTICAL_ONLY_NOT_RELEASE_APPROVAL":"OWNER_PROTECTED_LIVE_SOURCE_REATTESTATION_REQUIRED",
    canDeploy:false,canChangeBilling:false,canChangeApplicant:false,cloudflareAccess:false,
    livePaymentAttempted:false,productionDataModified:false,
    note:"Live serving Worker metadata, current approved pricing digest and rollback identity must be independently owner-attested before any baseline change."};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{console.log(JSON.stringify(attest(process.argv[2]||"."),null,2));}
  catch(err){console.error("READ_ONLY_COMMERCIAL_ATTESTATION_INCOMPLETE:",String(err?.message||"UNKNOWN").slice(0,160));process.exitCode=1;}
}
