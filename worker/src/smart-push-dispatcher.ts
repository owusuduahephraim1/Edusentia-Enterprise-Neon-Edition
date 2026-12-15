/**
 * Dedicated opt-in academic push scheduler. Runs independently of existing
 * Resend email notification queues and school billing/backup workflows.
 */
import type {Env} from "./types";
import {db} from "./db";
import {tenantDb} from "./tenant-db";
import {schoolAccessForTenantId} from "./school-access";
import {openSealedPushToken} from "./smart-push-enrollment";
import {parseFirebaseServiceAccount,sendFcmTeacherReminder} from "./fcm-http-v1";
import {smartPushPilotScope} from "./smart-push-pilot";

const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
type Tenant={tenant_id:string;database_name:string};
type Proof={tenantId:string;userId:string;sessionId:string;
  deviceDigest:string;tokenDigest:string;sealedToken:string;category:"attendance"|"sba"};

function isProof(value:unknown):value is Proof{
  if(!value||typeof value!=="object")return false;
  const proof=value as Record<string,unknown>;
  return ["tenantId","userId","sessionId"].every(k=>UUID.test(String(proof[k]||""))) &&
    ["deviceDigest","tokenDigest"].every(k=>/^[a-f0-9]{64}$/.test(String(proof[k]||""))) &&
    typeof proof.sealedToken==="string"&&proof.sealedToken.startsWith("v1.")&&
    (proof.category==="attendance"||proof.category==="sba");
}
/**
 * This function does nothing until all three independently reviewed feature
 * flags are enabled AND a protected, matching service account is present.
 * The schema migration is a separate approval, not installed automatically.
 */
export async function dispatchScheduledSmartPush(env:Env):Promise<{
  disabled:boolean;tenants:number;accepted:number;failed:number;cancelled:number;
}>{
  const summary={disabled:true,tenants:0,accepted:0,failed:0,cancelled:0};
  const pilot=smartPushPilotScope(env);
  if(env.SMART_PUSH_DELIVERY_ENABLED!=="true"||
    env.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED!=="true"||
    env.SMART_REMINDERS_ENABLED!=="true"||!pilot)return summary;
  // Invalid OAuth/project configuration MUST abort before any queue claims.
  parseFirebaseServiceAccount(env);
  summary.disabled=false;
  const master=db(env);
  // Strict first-device pilot: never query or claim work for another tenant.
  // The owner must separately approve a school-wide/multi-tenant rollout.
  const tenants=await master`select tenant_id,database_name
    from platform.tenant_control
    where status='active' and database_state='isolated_ready'
      and tenant_id=${pilot.tenantId}::uuid
    limit 1` as unknown as Tenant[];
  const workerId=crypto.randomUUID();
  for(const tenant of tenants){
    if(!UUID.test(String(tenant.tenant_id||"")))continue;
    // Shared commercial licence gate, independent of any device-consent state.
    const access=await schoolAccessForTenantId(env,String(tenant.tenant_id));
    if(access.mode!=="full")continue;
    const sql=tenantDb(env,String(tenant.database_name));
    summary.tenants++;
    try{
      const jobs=await sql`select job_id from public.smart_push_claim_due(
        ${workerId}::uuid,8::integer)`;
      for(const row of jobs){
        const jobId=String((row as any).job_id||"");
        if(!UUID.test(jobId))continue;
        let success=false,permanent=false;
        try{
          const rows=await sql`select public.smart_push_revalidate(
            ${jobId}::uuid,${workerId}::uuid) proof`;
          const proof=(rows[0] as any)?.proof;
          if(!isProof(proof)||proof.tenantId!==pilot.tenantId||proof.userId!==pilot.userId||proof.tenantId!==tenant.tenant_id){
            // Cancel a claim that has become stale or unauthorized.
            permanent=true;summary.cancelled++;
          }else{
            // Decrypt only after fresh attendance/SBA and role authorization.
            const token=await openSealedPushToken(env,proof);
            const result=await sendFcmTeacherReminder(env,token,proof.category);
            success=result.ok;
            if(success)summary.accepted++;
            else summary.failed++;
          }
        }catch{
          // Do not print provider error body, FCM token, OAuth token, user ID,
          // school name or the encrypted payload to scheduled Worker logs.
          summary.failed++;
        }
        try{
          await sql`select public.smart_push_complete(
            ${jobId}::uuid,${workerId}::uuid,${success},${permanent}) completed`;
        }catch{
          summary.failed++;
        }
      }
    }catch{
      // One unprepared school or transient Neon outage must not route tokens
      // into another tenant database or compromise other schools' reminders.
      summary.failed++;
    }
  }
  console.log(JSON.stringify({
    level:"info",service:"smart-academic-push",disabled:summary.disabled,
    tenants:summary.tenants,accepted:summary.accepted,
    failed:summary.failed,cancelled:summary.cancelled
  }));
  return summary;
}
