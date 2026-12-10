// Read-only Cloudflare deployment identity audit for one guarded Nipe payment rollout.
// Never retrieve secret values, change traffic, deploy versions or touch Neon.
import {fileURLToPath} from "node:url";
const ROOT="https://api.cloudflare.com/client/v4";
const NAME="edusentia-enterprise-neon-api";
const STAGED="18b84386-214d-4789-8a94-270116d0d7fe";
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function auditRollbackBaseline({accountId,token,fetcher=fetch}={}){
  if(!/^[a-f0-9]{32}$/i.test(String(accountId||"")))throw Error("Protected Cloudflare account ID missing");
  if(typeof token!=="string"||token.length<20)throw Error("Protected read-only Cloudflare token missing");
  let response;
  try{
    response=await fetcher(ROOT+"/accounts/"+accountId+"/workers/scripts/"+NAME+"/deployments",{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+token,Accept:"application/json"}
    });
  }catch{throw Error("Could not inspect Cloudflare Worker deployments")}
  if(response?.status!==200)throw Error("Worker deployment metadata unavailable: HTTP "+(response?.status??"unknown"));
  let data;
  try{data=await response.json()}catch{throw Error("Invalid Cloudflare deployment metadata")}
  const deployments=data?.result?.deployments;
  if(data?.success!==true||!Array.isArray(deployments)||!deployments.length)
    throw Error("Cloudflare did not confirm an active deployment");
  const active=deployments[0],allocations=active?.versions;
  if(!Array.isArray(allocations)||allocations.length!==1)
    throw Error("Live Worker has unexpected split traffic; refuse automatic rollback baseline");
  const versionId=allocations[0]?.version_id,percent=allocations[0]?.percentage;
  if(!uuid.test(String(versionId||""))||Number(percent)!==100)
    throw Error("Live Worker is not pinned to one 100% version");
  if(String(versionId).toLowerCase()===STAGED)
    throw Error("Staged payment version already became live unexpectedly");
  if(!uuid.test(String(active?.id||"")))
    throw Error("Invalid active Cloudflare deployment identifier");
  return Object.freeze({
    worker:NAME,activeVersionId:versionId,activeDeploymentId:active.id,
    activeTrafficPercentage:Number(percent),stagedVersionId:STAGED,
    stagedVersionNotDeployed:true,
    safeRollbackVersionRecorded:true
  });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const r=await auditRollbackBaseline({
      token:process.env.CLOUDFLARE_API_TOKEN,
      accountId:process.env.CLOUDFLARE_ACCOUNT_ID
    });
    console.log("Current 100% production Worker version: "+r.activeVersionId);
    console.log("Current active deployment ID: "+r.activeDeploymentId);
    console.log("Nipe limited payment version: uploaded, NOT deployed");
    if(process.env.GITHUB_STEP_SUMMARY){
      const {appendFileSync}=await import("node:fs");
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        "### Nipe GH₵2.00 payment rollout rollback identity (read only)\n"+
        "- Active production Worker version (100% traffic): \u0060"+r.activeVersionId+"\u0060\n"+
        "- Active deployment: \u0060"+r.activeDeploymentId+"\u0060\n"+
        "- Disabled Nipe payment version: \u0060"+r.stagedVersionId+"\u0060, **inactive**\n"+
        "- This check did not change Cloudflare deployment, secrets, account settings, Paystack payments or Neon records.\n");
    }
  }catch(e){
    console.error("::error::Rollback baseline verification failed: "+String(e?.message||"unknown"));
    process.exitCode=1;
  }
}
