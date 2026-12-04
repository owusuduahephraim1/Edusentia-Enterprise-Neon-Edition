// Optional, server-enforced licensing gate for authenticated, provisioned schools.
// Unapproved applicants need a separate email-verified applicant session;
// never treat a registration contact email as an authenticated school identity.
import type { Env, SessionContext } from "./types";
import { db } from "./db";

export type SchoolAccessReason =
  "approved"|"awaiting_activation"|"expired"|"not_started"|"suspended"|"not_approved"|"unavailable";
export type SchoolAccessDecision = {
  mode:"full"|"restricted";
  reason:SchoolAccessReason;
  approved:boolean;
  expiresAt:string|null;
  planCode:string;
  canPurchase:boolean;
  canActivate:boolean;
};
type Control = {
  status?:string|null;
  database_state?:string|null;
  license_status?:string|null;
  license_started_at?:string|Date|null;
  license_expires_at?:string|Date|null;
  plan_code?:string|null;
  requires_paid_activation?:boolean|null;
  paid_activation_active?:boolean|null;
};

export function decideSchoolAccess(record:Control|null,now:Date=new Date()):SchoolAccessDecision{
  const status=String(record?.status||"");
  const approved=status==="active"&&record?.database_state==="isolated_ready";
  const starts=record?.license_started_at?new Date(record.license_started_at).getTime():NaN;
  const expires=record?.license_expires_at?new Date(record.license_expires_at).getTime():NaN;
  const timestamp=now.getTime();
  const expiry=Number.isFinite(expires)?new Date(expires).toISOString():null;
  const planCode=String(record?.plan_code||"");
  const base={approved,expiresAt:expiry,planCode,canPurchase:approved,canActivate:approved};
  if(!record)return {...base,mode:"restricted",reason:"unavailable",canPurchase:false,canActivate:false};
  if(!approved){
    const reason=status==="suspended"?"suspended":"not_approved";
    return {...base,mode:"restricted",reason,canPurchase:false,canActivate:false};
  }
  if(record.license_status!=="active" || (record.requires_paid_activation===true&&record.paid_activation_active!==true))
    return {...base,mode:"restricted",reason:"awaiting_activation"};
  if(!Number.isFinite(starts)||!Number.isFinite(expires)||timestamp<starts)
    return {...base,mode:"restricted",reason:"not_started"};
  if(timestamp>=expires)
    return {...base,mode:"restricted",reason:"expired"};
  return {...base,mode:"full",reason:"approved"};
}

// Fail closed on all school business APIs, including direct RPC, R2 uploads,
// mobile/desktop clients, and third-party legacy workspaces. UI fading alone
// must never be treated as an entitlement check.
export function restrictedRouteAllowed(method:string,path:string,role:string,access:SchoolAccessDecision):boolean{
  if(access.mode==="full")return true;
  if(role!=="system_admin")return false;
  if(method==="GET" && (path==="/api/billing/catalog"||path==="/api/license/status"))return true;
  if(!access.approved)return false;
  if(method==="POST" && path==="/api/license/activate"&&access.canActivate)return true;
  if(method==="POST" && (path==="/api/billing/checkout"||path==="/api/billing/verify")&&access.canPurchase)return true;
  return false;
}

export async function schoolAccessForTenantId(env:Env,tenantId:string):Promise<SchoolAccessDecision>{
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId))return decideSchoolAccess(null);
  const master=db(env);
  // An old or unrelated payment is never proof of the currently active
  // licence. Match the completed order to the exact redeemed authorization,
  // plan and licensed academic coverage dates.
  const result=await master`
    select tc.status,tc.database_state,tc.license_status,
      tc.license_started_at,tc.license_expires_at,tc.plan_code,
      tc.requires_paid_activation,
      exists(
        select 1 from platform.billing_orders bo
          join platform.plan_authorizations pa on pa.id=bo.authorization_id
         where bo.tenant_id=tc.tenant_id and bo.status='active'
           and pa.tenant_id=tc.tenant_id and pa.status='used'
           and pa.to_plan_code=tc.plan_code
           and pa.license_starts_at=tc.license_started_at
           and pa.license_expires_at=tc.license_expires_at
           and bo.plan_code=tc.plan_code and bo.period_type=tc.license_period_type
      ) paid_activation_active
      from platform.tenant_control tc where tc.tenant_id=${tenantId}::uuid limit 1`;
  return decideSchoolAccess((result[0] as Control)||null);
}
\nexport async function schoolAccessForSession(env:Env,ctx:SessionContext):Promise<SchoolAccessDecision>{\n  return schoolAccessForTenantId(env,ctx.tenantId);\n}\n