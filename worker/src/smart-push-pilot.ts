import type {Env} from "./types";

// Exact owner-approved tenant AND teacher allowlist for the first live
// Firebase test. Missing or malformed IDs fail closed, even if three other
// SMART_PUSH flags were accidentally enabled in the Worker configuration.
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export type SmartPushPilotScope={tenantId:string;userId:string};
export function smartPushPilotScope(env:Env):SmartPushPilotScope|null{
  const tenantId=String(env.SMART_PUSH_PILOT_TENANT_ID||"").trim().toLowerCase();
  const userId=String(env.SMART_PUSH_PILOT_TEACHER_USER_ID||"").trim().toLowerCase();
  if(!UUID.test(tenantId)||!UUID.test(userId))return null;
  if(/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(tenantId)||
     /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(userId))return null;
  return {tenantId,userId};
}
export function approvedSmartPushPilotTeacher(env:Env,tenantId:string,userId:string):boolean{
  const scope=smartPushPilotScope(env);
  return Boolean(scope&&tenantId.toLowerCase()===scope.tenantId&&
    userId.toLowerCase()===scope.userId);
}
