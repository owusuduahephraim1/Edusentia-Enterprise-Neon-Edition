/**
 * Staged Cloudflare Worker secret-update safety gate.
 * No secret values are written to logs or repository. Only metadata / hashes
 * of nonsecret values are recorded in the ephemeral Actions runner.
 * A candidate version is never deployed until this verifies every other
 * binding remains unchanged and the serving deployment is stable.
 */
import fs from "node:fs";
import {createHash} from "node:crypto";
import {currentDeploymentSnapshot,normalizeBindings} from "./audit-resend-undeployed-worker-version.mjs";
import {inspectStagingVersion} from "./launch-applicant-staging-readonly-audit.mjs";
const WORKER="edusentia-enterprise-neon-api-staging";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const UUID=/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const EXACT_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export class StagedVersionRefusal extends Error {
  constructor(code){super(code);this.name="StagedVersionRefusal";this.code=code;}
}
const refuse=code=>{throw new StagedVersionRefusal(code);};
const hash=obj=>createHash("sha256").update(JSON.stringify(obj)).digest("hex");
const canonical=object=>Object.fromEntries(Object.entries(object).sort(([a],[b])=>a.localeCompare(b)));
export function bindingFingerprint(raw){
  const bindings=normalizeBindings(raw);
  if(new Set(bindings.map(x=>x.name)).size!==bindings.length)
    refuse("STAGE_DUPLICATE_BINDINGS");
  // Preserve each non-target binding including target-specific R2 metadata.
  // Cloudflare secrets are write-only: compare their name/type, never content.
  const rawList=Array.isArray(raw)?raw:
    Object.entries(raw).map(([name,value])=>({name,...value}));
  return rawList.filter(x=>x.name!=="DATABASE_URL").map(x=>({
    name:x.name,type:x.type,
    digest:x.type==="secret_text"?null:hash(canonical(x))
  })).sort((a,b)=>a.name.localeCompare(b.name));
}
export function assertVersionParity(before,after){
  if(JSON.stringify(before)!==JSON.stringify(after))
    refuse("STAGE_BINDING_PARITY_CHANGED");
  return true;
}
export function parseCandidateId(logText,existingId){
  const matches=Array.from(new Set((String(logText||"").match(UUID)||[]).map(s=>s.toLowerCase())));
  if(matches.length!==1||matches[0]===String(existingId).toLowerCase())
    refuse("STAGE_NEW_VERSION_ID_NOT_UNAMBIGUOUS");
  return matches[0];
}
export function assertScope(env={}){
  if(env.GITHUB_REPOSITORY!==REPO||env.GITHUB_ACTOR!=="owusuduahephraim1"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/main"||
     env.EDUSENTIA_QA_DB_ACTION!=="ATTEST_AND_REBIND_STAGING_ONLY"||
     !/^[0-9a-f]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
     String(env.CLOUDFLARE_API_TOKEN||"").length<20)
    refuse("STAGE_PROTECTED_ENVIRONMENT_REQUIRED");
}
export async function createInspector({env=process.env,fetcher=fetch}={}){
  assertScope(env);
  const root="https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+
    "/workers/scripts/"+WORKER;
  async function get(path){
    let response,body;
    try{
      response=await fetcher(root+path,{
        method:"GET",redirect:"error",signal:AbortSignal.timeout(20000),
        headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN}
      });
      if(!response.ok)refuse("STAGE_CLOUDFLARE_HTTP_ERROR");
      body=await response.json();
    }catch(e){if(e instanceof StagedVersionRefusal)throw e;refuse("STAGE_PROVIDER_UNREACHABLE");}
    if(body?.success!==true)refuse("STAGE_INVALID_PROVIDER_RESPONSE");
    return body;
  }
  return {get};
}
export async function baseline({env=process.env,fetcher=fetch}={}){
  const {get}=await createInspector({env,fetcher});
  const dep=currentDeploymentSnapshot(await get("/deployments"));
  if(dep.versions.length!==1||dep.versions[0].percentage!==100)
    refuse("STAGE_GRADUAL_DEPLOYMENT_NOT_SUPPORTED");
  const id=dep.versions[0].version_id;
  const json=await get("/versions/"+encodeURIComponent(id));
  inspectStagingVersion(json.result,id);
  const bindings=normalizeBindings(json.result?.resources?.bindings);
  if(bindings.find(x=>x.name==="OBJECTS")?.type!=="r2_bucket")
    refuse("STAGE_R2_BUCKET_BINDING_MISSING");
  const raw=json.result.resources.bindings;
  const item=Array.isArray(raw)?raw.find(x=>x.name==="OBJECTS"):raw?.OBJECTS;
  if(item?.bucket_name!=="edusentia-teacher-library-staging")
    refuse("STAGE_R2_BUCKET_NOT_SYNTHETIC");
  return Object.freeze({
    sourceVersion:id,
    deploymentId:dep.deployment_id,
    bindingFingerprint:bindingFingerprint(json.result.resources.bindings)
  });
}
export async function verifyCandidate({before,candidateId,env=process.env,fetcher=fetch}={}){
  if(!before||!EXACT_UUID.test(String(candidateId||"")))refuse("STAGE_INVALID_CANDIDATE_ID");
  const {get}=await createInspector({env,fetcher});
  const dep=currentDeploymentSnapshot(await get("/deployments"));
  if(dep.deployment_id!==before.deploymentId ||
     dep.versions.length!==1||dep.versions[0].version_id!==before.sourceVersion||
     dep.versions[0].percentage!==100)
    refuse("STAGE_DEPLOYMENT_CHANGED_WHILE_PREPARING");
  if(candidateId===before.sourceVersion)refuse("STAGE_VERSION_ALREADY_DEPLOYED");
  const json=await get("/versions/"+encodeURIComponent(candidateId));
  if(json.result?.id!==candidateId)refuse("STAGE_CANDIDATE_VERSION_MISMATCH");
  inspectStagingVersion(json.result,candidateId);
  const bindings=normalizeBindings(json.result.resources.bindings);
  if(bindings.find(x=>x.name==="OBJECTS")?.type!=="r2_bucket")
    refuse("STAGE_CANDIDATE_R2_BINDING_MISSING");
  const raw=json.result.resources.bindings;
  const item=Array.isArray(raw)?raw.find(x=>x.name==="OBJECTS"):raw?.OBJECTS;
  if(item?.bucket_name!=="edusentia-teacher-library-staging")
    refuse("STAGE_CANDIDATE_R2_TARGET_MISMATCH");
  assertVersionParity(before.bindingFingerprint,
    bindingFingerprint(json.result.resources.bindings));
  return Object.freeze({candidateVersionInspected:true,
    existingBindingsPreserved:true,allCommercialAndApplicantGatesDisabled:true,
    eligibleForExplicitStagingOnlyDeployment:true});
}
export async function verifyDeployment({before,candidateId,env=process.env,fetcher=fetch}={}){
  if(!before||!EXACT_UUID.test(String(candidateId||""))||candidateId===before.sourceVersion)
    refuse("STAGE_FINAL_VERSION_ID_INVALID");
  const {get}=await createInspector({env,fetcher});
  const dep=currentDeploymentSnapshot(await get("/deployments"));
  if(dep.deployment_id===before.deploymentId||
     dep.versions.length!==1||dep.versions[0].version_id!==candidateId||
     dep.versions[0].percentage!==100)
    refuse("STAGE_EXPECTED_CANDIDATE_NOT_SERVING");
  const info=await get("/versions/"+encodeURIComponent(candidateId));
  if(info.result?.id!==candidateId)refuse("STAGE_SERVING_VERSION_ID_MISMATCH");
  inspectStagingVersion(info.result,candidateId);
  const raw=info.result.resources.bindings;
  const item=Array.isArray(raw)?raw.find(x=>x.name==="OBJECTS"):raw?.OBJECTS;
  if(item?.type!=="r2_bucket"||
     item.bucket_name!=="edusentia-teacher-library-staging")
    refuse("STAGE_FINAL_R2_TARGET_MISMATCH");
  assertVersionParity(before.bindingFingerprint,bindingFingerprint(raw));
  return Object.freeze({
    outcome:"STAGING_VERIFIED_QA_CANDIDATE_SERVING",
    candidateVersionId:candidateId,
    publishedToStagingOnly:true,
    preexistingBindingsPreserved:true,
    productionWrites:0
  });
}

const args=process.argv.slice(2);
if(args.length){
  (async()=>{
    const action=args[0];
    if(action==="baseline" && args.length===2){
      const snapshot=await baseline();
      fs.writeFileSync(args[1],JSON.stringify(snapshot),{mode:0o600});
      process.stdout.write("STAGING_PREDEPLOY_BINDINGS_SNAPSHOTTED\n");
    }else if(action==="candidate-id" && args.length===3){
      const before=JSON.parse(fs.readFileSync(args[1],"utf8"));
      process.stdout.write(parseCandidateId(fs.readFileSync(args[2],"utf8"),
        before.sourceVersion)+"\n");
    }else if(action==="verify" && args.length===3){
      const before=JSON.parse(fs.readFileSync(args[1],"utf8"));
      const result=await verifyCandidate({before,candidateId:args[2]});
      process.stdout.write(JSON.stringify(result)+"\n");
    }else if(action==="deployed" && args.length===3){
      const before=JSON.parse(fs.readFileSync(args[1],"utf8"));
      const result=await verifyDeployment({before,candidateId:args[2]});
      process.stdout.write(JSON.stringify(result)+"\n");
    }else refuse("STAGE_COMMAND_NOT_RECOGNIZED");
  })().catch(e=>{
    process.stderr.write((e instanceof StagedVersionRefusal?e.code:"STAGE_VERSION_CHECK_FAILED")+"\n");
    process.exitCode=1;
  });
}
