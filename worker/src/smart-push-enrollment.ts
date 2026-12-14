// Secure tenant/session-scoped FCM token registration. Delivery remains OFF.
// No Firebase service-account credential belongs in this module or the APK.
import type {Env,SessionContext} from "./types";
import type {Sql} from "./db";
import {tenantTx} from "./db";
import {error,json,readJson} from "./http";

const PREFIX="/api/smart-push/";
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const FCM=/^[A-Za-z0-9:_-]{20,4096}$/;
const encoder=new TextEncoder();
const bytesToUrl=(bytes:Uint8Array)=>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");

function keyMaterial(env:Env){
  const encoded=String(env.SMART_PUSH_TOKEN_CRYPTO_KEY_B64||"");
  if(!/^[A-Za-z0-9_-]{43}=?$/.test(encoded))
    throw Object.assign(new Error("Push encryption key is not configured"),{code:"push_crypto_unavailable",status:503});
  const normalized=encoded.replace(/-/g,"+").replace(/_/g,"/");
  let raw:Uint8Array<ArrayBuffer>;
  try{const decoded=Uint8Array.from(atob(normalized.padEnd(44,"=")),x=>x.charCodeAt(0));raw=new Uint8Array(32);raw.set(decoded);if(decoded.length!==32)throw Error("invalid-key");}
  catch{throw Object.assign(new Error("Push encryption key is invalid"),{code:"push_crypto_unavailable",status:503});}
  if(raw.length!==32)throw Object.assign(new Error("Push encryption key length is invalid"),{code:"push_crypto_unavailable",status:503});
  return raw;
}
async function sealToken(token:string,deviceId:string,ctx:SessionContext,env:Env){
  const raw=keyMaterial(env);
  const hm=await crypto.subtle.importKey("raw",raw,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const hmac=async(value:string)=>{
    const signed=await crypto.subtle.sign("HMAC",hm,encoder.encode(value));
    return Array.from(new Uint8Array(signed)).map(x=>x.toString(16).padStart(2,"0")).join("");
  };
  const digest=await hmac("edusentia:push:token:v1:"+token);
  const deviceDigest=await hmac("edusentia:push:device:v1:"+deviceId);
  const aad=encoder.encode([ctx.tenantId,ctx.userId,ctx.sessionId,deviceDigest].join(":"));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt"]);
  const sealed=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},key,encoder.encode(token));
  return {digest,deviceDigest,sealed:"v1."+bytesToUrl(iv)+"."+bytesToUrl(new Uint8Array(sealed))};
}
function teacherOnly(ctx:SessionContext){
  return ctx.role==="class_teacher"||ctx.role==="subject_teacher";
}
export async function handleSmartPushDevice(
  request:Request,env:Env,sql:Sql,ctx:SessionContext,requestId:string
):Promise<Response|null>{
  const path=new URL(request.url).pathname;
  if(!path.startsWith(PREFIX))return null;
  if(!teacherOnly(ctx))return error("forbidden","Only signed-in teachers can manage their push notifications",403,requestId);
  if(!["/api/smart-push/device","/api/smart-push/preferences"].includes(path))
    return error("not_found","Unknown push preference route",404,requestId);
  const enabled=env.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED==="true"&&env.SMART_REMINDERS_ENABLED==="true";
  // A disabled or non-migrated environment cannot silently accept a token.
  if(!enabled)return json({enabled:false,deliveryEnabled:false,registeredDeviceCount:0});
  if(path==="/api/smart-push/preferences"){
    if(request.method==="PUT"){
      const body=await readJson<{attendance?:unknown;sba?:unknown;quietStart?:unknown;quietEnd?:unknown}>(request);
      const attendance=body.attendance,sba=body.sba;
      const quietStart=String(body.quietStart||""),quietEnd=String(body.quietEnd||"");
      const time=/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
      if(typeof attendance!=="boolean"||typeof sba!=="boolean"||
         !time.test(quietStart)||!time.test(quietEnd))
        return error("invalid_push_preferences","Choose valid notification categories and quiet hours",422,requestId);
      const [updated]=await tenantTx<any[]>(sql,ctx,txn=>[
        txn`select public.smart_push_set_preferences(${ctx.sessionId}::uuid,${attendance},${sba},
          ${quietStart}::time,${quietEnd}::time) changed`
      ]);
      return json({updated:Number((updated[0] as any)?.changed||0),deliveryEnabled:false});
    }
    if(request.method!=="GET")return error("method_not_allowed","Use GET or PUT for push preferences",405,requestId);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.smart_push_preferences(${ctx.sessionId}::uuid) result`
    ]);
    return json({enabled:true,deliveryEnabled:false,...(rows[0] as any)?.result});
  }
  if(request.method==="POST"){
    const body=await readJson<{token?:unknown;deviceId?:unknown;consent?:unknown}>(request);
    const token=String(body.token||""),deviceId=String(body.deviceId||"");
    if(body.consent!==true||!FCM.test(token)||!UUID.test(deviceId))
      return error("invalid_push_enrollment","Valid device identity and explicit opt-in are required",422,requestId);
    const sealed=await sealToken(token,deviceId,ctx,env);
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.smart_push_enroll(
        ${ctx.sessionId}::uuid,${sealed.digest},${sealed.sealed},${sealed.deviceDigest}) result`
    ]);
    if((rows[0] as any)?.result?.registered!==true)
      return error("push_enrollment_failed","Device enrollment was not confirmed",503,requestId);
    return json({registered:true,deliveryEnabled:false});
  }
  if(request.method==="DELETE"){
    const body=await readJson<{token?:unknown}>(request);
    const token=body.token==null?"":String(body.token);
    if(token&&!FCM.test(token))return error("invalid_push_token","Invalid device token",422,requestId);
    // Deletion may omit the token to revoke every device on this session.
    const digest=token?(await sealToken(token,crypto.randomUUID(),ctx,env)).digest:null;
    const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.smart_push_revoke(${ctx.sessionId}::uuid,${digest}) removed`
    ]);
    return json({revoked:Number((rows[0] as any)?.removed||0),deliveryEnabled:false});
  }
  return error("method_not_allowed","Unsupported push preference method",405,requestId);
}
