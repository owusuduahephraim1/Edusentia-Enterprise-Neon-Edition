import type {Env,SessionContext} from "./types";
import type {Sql} from "./db";
import {tenantTx} from "./db";
import {json,error} from "./http";
import {approvedSmartPushPilotTeacher} from "./smart-push-pilot";

/** Opt-in, read-only task preview. Never creates a score, absence, or push. */
export async function handleSmartReminders(request:Request,env:Env,sql:Sql,ctx:SessionContext,requestId:string):Promise<Response|null>{
  if(new URL(request.url).pathname!=="/api/smart-reminders")return null;
  if(request.method!=="GET")return error("method_not_allowed","Use GET for smart reminders",405,requestId);
  if(ctx.role!=="class_teacher"&&ctx.role!=="subject_teacher")
    return error("forbidden","Only assigned school teachers can view academic reminders",403,requestId);
  // Fail closed until protected schema migration and serving Worker opt-in pass.
  if(env.SMART_REMINDERS_ENABLED!=="true"||
    !approvedSmartPushPilotTeacher(env,ctx.tenantId,ctx.userId))
    return json({enabled:false,items:[],generatedAt:new Date().toISOString()});
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.smart_reminder_preview() items`
  ]);
  const items=(rows[0] as any)?.items;
  if(!Array.isArray(items))throw Object.assign(new Error("Invalid smart reminder preview"),{code:"invalid_reminder_preview",status:503});
  return json({enabled:true,items:items.slice(0,32),generatedAt:new Date().toISOString()});
}
