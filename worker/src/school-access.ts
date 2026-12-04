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
  if(record.license_status!=="active")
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

export async function schoolAccessForSession(env:Env,ctx:SessionContext):Promise<SchoolAccessDecision>{
  const master=db(env);
  const result=await master`
    select status,database_state,license_status,license_started_at,license_expires_at,plan_code
      from platform.tenant_control where tenant_id=${ctx.tenantId}::uuid limit 1`;
  return decideSchoolAccess((result[0] as Control)||null);
}
