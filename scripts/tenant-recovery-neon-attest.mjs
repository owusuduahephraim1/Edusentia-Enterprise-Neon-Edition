/** Independent Neon control-plane attestation for production source, read-only. */
export class TenantRecoveryNeonRefusal extends Error{
 constructor(code){super(code);this.name="TenantRecoveryNeonRefusal";this.code=code;}
}
const refuse=code=>{throw new TenantRecoveryNeonRefusal(code);};
const PROJECT="calm-grass-25059501";
const BRANCH="br-billowing-sun-b5jctvmk";
export async function attestProductionTenantNeon({env=process.env,fetcher=fetch}={}){
 if(env.EDUSENTIA_RECOVERY_SOURCE_PROJECT_ID!==PROJECT||
    env.EDUSENTIA_RECOVERY_SOURCE_BRANCH_ID!==BRANCH||
    typeof env.EDUSENTIA_RECOVERY_NEON_API_KEY!=="string"||
    env.EDUSENTIA_RECOVERY_NEON_API_KEY.length<20||
    !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(
      env.EDUSENTIA_RECOVERY_PRODUCTION_HOST||""))
  refuse("RECOVERY_NEON_SOURCE_PINNING_REQUIRED");
 const base="https://console.neon.tech/api/v2/projects/"+PROJECT;
 const header={Authorization:"Bearer "+env.EDUSENTIA_RECOVERY_NEON_API_KEY,
  Accept:"application/json"};
 async function get(path){
  try{
   const r=await fetcher(base+path,{method:"GET",headers:header});
   if(r?.status!==200)return refuse("RECOVERY_NEON_PROVIDER_ATTESTATION_REFUSED");
   return await r.json();
  }catch{refuse("RECOVERY_NEON_PROVIDER_ATTESTATION_REFUSED");}
 }
 const branch=(await get("/branches/"+BRANCH))?.branch;
 if(branch?.id!==BRANCH||branch.project_id!==PROJECT)
  refuse("RECOVERY_NEON_SOURCE_BRANCH_MISMATCH");
 const endpoints=(await get("/endpoints"))?.endpoints;
 if(!Array.isArray(endpoints)||
    !endpoints.some(x=>x.branch_id===BRANCH&&x.project_id===PROJECT&&
      x.host===env.EDUSENTIA_RECOVERY_PRODUCTION_HOST&&
      x.type==="read_write"&&x.disabled!==true))
  refuse("RECOVERY_NEON_SOURCE_ENDPOINT_MISMATCH");
 return {status:"PRODUCTION_NEON_SOURCE_PROVIDER_ATTESTED",
  sourceProjectId:PROJECT,sourceBranchId:BRANCH,
  sourceHostMatched:true,providerAttested:true,noNeonWrites:true};
}
