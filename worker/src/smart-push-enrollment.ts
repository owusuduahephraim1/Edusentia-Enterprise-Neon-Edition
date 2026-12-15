// Secure tenant/session-scoped FCM token registration. Delivery remains OFF.
// No Firebase service-account credential belongs in this module or the APK.
import type {Env,SessionContext} from "./types";
import type {Sql} from "./db";
import {tenantTx} from "./db";
import {error,json,readJson} from "./http";
import {approvedSmartPushPilotTeacher} from "./smart-push-pilot";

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
  const enabled=env.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED==="true"&&env.SMART_REMINDERS_ENABLED==="true"&&
    approvedSmartPushPilotTeacher(env,ctx.tenantId,ctx.userId);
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

/** Decrypt a token only inside the protected scheduled sender, with exact
 *  tenant/user/session/device authenticated data and an HMAC lookup match. */
export async function openSealedPushToken(
  env:Env,record:{
    tenantId:string;userId:string;sessionId:string;
    deviceDigest:string;tokenDigest:string;sealedToken:string;
  }
):Promise<string>{
  if(!/^[0-9a-f]{64}$/.test(record.deviceDigest)||
     !/^[0-9a-f]{64}$/.test(record.tokenDigest))throw Error("push_context_invalid");
  const segments=String(record.sealedToken||"").split(".");
  if(segments.length!==3||segments[0]!=="v1"||
    !/^[A-Za-z0-9_-]{16}$/.test(segments[1])||
    !/^[A-Za-z0-9_-]{40,5500}$/.test(segments[2]))throw Error("push_ciphertext_invalid");
  const bytesFromUrl=(part:string)=>{
    const binary=atob(part.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(part.length/4)*4,"="));
    const output=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)output[i]=binary.charCodeAt(i);
    return output;
  };
  const iv=bytesFromUrl(segments[1]),ciphertext=bytesFromUrl(segments[2]);
  if(iv.length!==12)throw Error("push_ciphertext_invalid");
  const raw=keyMaterial(env);
  const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);
  const aad=encoder.encode([
    record.tenantId,record.userId,record.sessionId,record.deviceDigest
  ].join(":"));
  let token:string;
  try{
    const decrypted=await crypto.subtle.decrypt({
      name:"AES-GCM",iv:new Uint8Array(iv),additionalData:aad
    },key,new Uint8Array(ciphertext));
    token=new TextDecoder("utf-8",{fatal:true}).decode(decrypted);
  }catch{throw Error("push_ciphertext_authentication_failed");}
  if(!FCM.test(token))throw Error("push_plaintext_invalid");
  const hmac=await crypto.subtle.importKey(
    "raw",raw,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const digest=new Uint8Array(await crypto.subtle.sign(
    "HMAC",hmac,encoder.encode("edusentia:push:token:v1:"+token)));
  const expected=Array.from(digest,x=>x.toString(16).padStart(2,"0")).join("");
  let mismatch=0;for(let i=0;i<64;i++)mismatch|=expected.charCodeAt(i)^record.tokenDigest.charCodeAt(i);
  if(mismatch!==0)throw Error("push_token_integrity_failed");
  return token;
}
