// Read-only API audit for the existing GitHub Actions -> Cloudflare pipeline.
// Never deploy, mutate tokens, read secret values, or log Cloudflare responses.
import {fileURLToPath} from "node:url";
import {checkWorkerSecretBindings} from "./verify-worker-secret-bindings.mjs";

const API="https://api.cloudflare.com/client/v4";
const WORKER="edusentia-enterprise-neon-api";
const BUCKET="edusentia-enterprise-neon";
const ACCOUNT_ID=/^[a-f0-9]{32}$/i;

function fail(message,status){
  const error=new Error(message);
  if(Number.isInteger(status))error.httpStatus=status;
  throw error;
}

async function getCloudflare(fetcher,token,path,label){
  let response;
  try{
    response=await fetcher(API+path,{
      method:"GET",
      headers:{Authorization:"Bearer "+token,Accept:"application/json"},
      redirect:"error",
      signal:AbortSignal.timeout(15000)
    });
  }catch{
    fail("Cloudflare "+label+" request failed (details suppressed)");
  }
  if(!response?.ok)fail("Cloudflare "+label+" returned HTTP "+String(response?.status||"unknown"),response?.status);
  let body;
  try{body=await response.json();}
  catch{fail("Cloudflare "+label+" did not return valid JSON");}
  if(body?.success!==true)fail("Cloudflare "+label+" API verification failed (response suppressed)");
  return body;
}

export async function auditCloudflareAutomation({token,accountId,fetcher=fetch}){
  if(!ACCOUNT_ID.test(String(accountId||"")))
    fail("Cloudflare account ID is missing or invalid");
  if(typeof token!=="string"||token.length<20)
    fail("Cloudflare API token is missing or invalid");
  // User- and account-owned API tokens use different verification endpoints.
  // Only a 401/403/404 can trigger the account-token verification fallback.
  let verified;
  try{
    verified=await getCloudflare(fetcher,token,"/user/tokens/verify","user token verification");
  }catch(error){
    if(![401,403,404].includes(error.httpStatus))throw error;
    verified=await getCloudflare(fetcher,token,
      "/accounts/"+accountId+"/tokens/verify","account token verification");
  }
  if(verified?.result?.status!=="active")
    fail("Cloudflare API token is not active");

  const settings=await getCloudflare(fetcher,token,
    "/accounts/"+accountId+"/workers/scripts/"+WORKER+"/settings",
    "production Worker settings");
  checkWorkerSecretBindings(settings); // Secret names/types only, never values.
  const r2Bindings=settings.result.bindings.filter(b=>b?.type==="r2_bucket"&&b.name==="OBJECTS");
  if(r2Bindings.length!==1||r2Bindings[0].bucket_name!==BUCKET)
    fail("Production Worker R2 binding is absent or mismatched");

  await getCloudflare(fetcher,token,
    "/accounts/"+accountId+"/r2/buckets/"+BUCKET,"existing R2 bucket");
  return {token:"active",worker:WORKER,r2Bucket:BUCKET,verified:true};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const result=await auditCloudflareAutomation({
      token:process.env.CLOUDFLARE_API_TOKEN,
      accountId:process.env.CLOUDFLARE_ACCOUNT_ID
    });
    console.log("Cloudflare read-only automation readiness passed: token active, existing Worker bindings and R2 accessible.");
    console.log("This proves read access only; it does not authorize a deploy or prove protected QA database secret targets.");
    if(process.env.GITHUB_STEP_SUMMARY){
      const {appendFileSync}=await import("node:fs");
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        "### Cloudflare CI/CD API readiness\n"+
        "- Production API token: active\n"+
        "- Existing Worker required secret names/types and R2 binding: verified\n"+
        "- Existing R2 bucket: accessible without mutation\n"+
        "- No production deploy, token mutation, secret value retrieval or database write performed.\n");
    }
  }catch(error){
    console.error("::error::Cloudflare automation readiness failed: "+String(error.message||"Unknown failure"));
    process.exitCode=1;
  }
}
