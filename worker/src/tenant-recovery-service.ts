/**
 * Centrally authorized per-tenant isolated recovery control plane.
 * No school user chooses a database, R2 path, Cloudflare credentials or branch.
 * This service never performs or certifies physical restoration itself.
 */
import type {Env,SessionContext} from "./types";
import {db} from "./db";
import {tenantDatabaseName} from "./tenant-db";
type TenantBinding={tenant_id:string;tenant_code:string;database_name:string;status:string;database_state:string};
function refuse(message:string,code:string,status:number):never{
 throw Object.assign(new Error(message),{code,status});
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function checkRecoveryTenantContext(ctx:SessionContext,row:TenantBinding){
 if(ctx.role!=="system_admin"||ctx.assuranceLevel<2)
  refuse("Verified school System Administrator MFA required","mfa_required",403);
 if(!UUID.test(ctx.tenantId)||!row||row.tenant_id.toLowerCase()!==ctx.tenantId.toLowerCase()||
    row.tenant_code!==ctx.tenantCode||row.database_name!==ctx.databaseName||
    row.database_name!==tenantDatabaseName(row.tenant_code)||
    row.status!=="active"||row.database_state!=="isolated_ready")
  refuse("School registry and authorized session do not match","recovery_tenant_mismatch",403);
 return {tenantId:ctx.tenantId,tenantCode:ctx.tenantCode,databaseName:ctx.databaseName};
}
export async function schoolRecoveryBinding(env:Env,ctx:SessionContext){
 if(ctx.role!=="system_admin"||ctx.assuranceLevel<2)
  refuse("Verified school System Administrator MFA required","mfa_required",403);
 if(!UUID.test(ctx.tenantId))refuse("Invalid school session","recovery_tenant_mismatch",403);
 const rows=await db(env)`select tenant_id,tenant_code,database_name,status,database_state
   from platform.tenant_control where tenant_id=${ctx.tenantId}::uuid limit 2`;
 if(rows.length!==1)refuse("School registry entry not found","recovery_tenant_not_found",404);
 return checkRecoveryTenantContext(ctx,rows[0] as TenantBinding);
}
// A real multi-tenant PostgreSQL restore and isolated application test
// have not yet been independently certified. Configuration alone cannot
// enable this feature before the physical executor is reviewed.
const PHYSICAL_MULTI_TENANT_EXECUTOR_CERTIFIED=false;
function ready(env:Env){
 return PHYSICAL_MULTI_TENANT_EXECUTOR_CERTIFIED&& env.EDUSENTIA_MULTITENANT_RECOVERY_READY==="true"&&
   env.EDUSENTIA_MULTITENANT_RECOVERY_APPROVED==="true"&&
   String(env.EDUSENTIA_MULTITENANT_RECOVERY_DISPATCH_TOKEN||"").length>=30;
}
export async function schoolRecoveryAction(env:Env,ctx:SessionContext,action:string){
 const tenant=await schoolRecoveryBinding(env,ctx);
 const enabled=ready(env);
 if(action==="isolated_restore_status")return {
   mode:"tenant_isolated_production_recovery",
   status:enabled?"ready_for_isolated_restore_test":"blocked",start_allowed:enabled,
   tenant_code:tenant.tenantCode,recovery_scope:"full_postgres_and_protected_r2",
   reason:enabled?"Protected tenant-aware runner is provisioned; physical verification still required.":
     "Central recovery executor has not passed provider and cross-tenant acceptance.",
   no_live_data_modified:true,requires_separate_backup_password:false,
   full_school_recovery_certified:false
 };
 if(action!=="isolated_restore_start")
  refuse("Unsupported recovery action","recovery_action_invalid",400);
 if(!enabled)
  refuse("Central recovery is not yet certified or enabled; no school data changed",
    "recovery_executor_not_ready",409);
 const runId=crypto.randomUUID();
 const url="https://api.github.com/repos/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/workflows/edusentia-multitenant-isolated-recovery.yml/dispatches";
 let response:Response;
 try{
  response=await fetch(url,{method:"POST",headers:{
    Authorization:"Bearer "+env.EDUSENTIA_MULTITENANT_RECOVERY_DISPATCH_TOKEN,
    Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"
  },body:JSON.stringify({ref:"main",inputs:{
    tenant_id:tenant.tenantId,tenant_code:tenant.tenantCode,
    database_name:tenant.databaseName,run_id:runId
  }})});
 }catch{refuse("Recovery runner could not be reached","recovery_dispatch_unavailable",503);}
 if(response.status!==204)
  refuse("Recovery runner did not accept the request","recovery_dispatch_refused",503);
 return {status:"queued",run_id:runId,tenant_code:tenant.tenantCode,
   no_live_data_modified:true,actual_restore_verified:false,
   full_school_recovery_certified:false};
}