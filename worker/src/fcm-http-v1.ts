
/**
 * Cloudflare Worker-only Firebase Cloud Messaging HTTP v1 transport.
 * Never import or expose this file from the Android APK or frontend.
 * Zero sends occur unless the separate scheduled dispatcher explicitly calls it.
 */
import type {Env} from "./types";
import {smartPushPilotScope} from "./smart-push-pilot.ts";

const OAUTH_TOKEN_URL="https://oauth2.googleapis.com/token";
const FCM_SCOPE="https://www.googleapis.com/auth/firebase.messaging";
const PROJECT_ID=/^[a-z][a-z0-9-]{4,98}[a-z0-9]$/;
const FCM_DEVICE_TOKEN=/^[A-Za-z0-9:_-]{20,4096}$/;
const base64url=(data:Uint8Array)=>btoa(String.fromCharCode(...data)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const encoded=(value:string)=>base64url(new TextEncoder().encode(value));
export type FcmCategory="attendance"|"sba";
type Account={project_id:string;client_email:string;private_key:string;private_key_id?:string;token_uri?:string};
type Transport={fetcher?:typeof fetch;time?:()=>number};
export type FcmSendResult={ok:boolean;permanent:boolean;code:string;status:number};

/** Fail closed on missing credentials, cross-project service accounts or arbitrary OAuth origins. */
export function parseFirebaseServiceAccount(env:Env):Account {
  const raw=String(env.FIREBASE_FCM_SERVICE_ACCOUNT_JSON||"");
  const expected=String(env.FIREBASE_FCM_PROJECT_ID||"");
  if(!raw||!PROJECT_ID.test(expected))throw Error("firebase_configuration_missing");
  let value:Record<string,unknown>;
  try{value=JSON.parse(raw) as Record<string,unknown>;}catch{throw Error("firebase_configuration_invalid");}
  if(value.project_id!==expected||typeof value.client_email!=="string"||
      !/^[a-z0-9._-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(value.client_email)||
      typeof value.private_key!=="string"||
      !/^-----BEGIN PRIVATE KEY-----\n[A-Za-z0-9+/=\s]+\n-----END PRIVATE KEY-----\n?$/.test(value.private_key)||
      !value.client_email.endsWith("@"+expected+".iam.gserviceaccount.com")||
      (value.token_uri&&value.token_uri!==OAUTH_TOKEN_URL))throw Error("firebase_configuration_mismatch");
  return value as Account;
}

async function signedAssertion(account:Account,now:number):Promise<string>{
  const header=encoded(JSON.stringify({alg:"RS256",typ:"JWT",...(account.private_key_id?{kid:account.private_key_id}:{})}));
  const payload=encoded(JSON.stringify({
    iss:account.client_email,scope:FCM_SCOPE,aud:OAUTH_TOKEN_URL,
    iat:Math.floor(now/1000),exp:Math.floor(now/1000)+3000
  }));
  const assertion=header+"."+payload;
  const decoded=atob(account.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,""));
  const bytes=new Uint8Array(decoded.length);
  for(let i=0;i<decoded.length;i++)bytes[i]=decoded.charCodeAt(i);
  const signing=await crypto.subtle.importKey("pkcs8",bytes.buffer,{
    name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"
  },false,["sign"]);
  const signature=await crypto.subtle.sign("RSASSA-PKCS1-v1_5",signing,new TextEncoder().encode(assertion));
  return assertion+"."+base64url(new Uint8Array(signature));
}
function takeFetcher(transport:Transport){return transport.fetcher||fetch;}
let cachedAccess: {identity:string;token:string;expiresAt:number}|null=null;
async function oauthToken(account:Account,transport:Transport):Promise<string>{
  const now=(transport.time||Date.now)();
  const identity=[account.project_id,account.client_email,account.private_key_id||""].join("|");
  // Provider-mocked QA calls never reuse a production or previous-test token.
  if(!transport.fetcher&&cachedAccess?.identity===identity&&cachedAccess.expiresAt>now)
    return cachedAccess.token;
  const assertion=await signedAssertion(account,now);
  const response=await takeFetcher(transport)(OAUTH_TOKEN_URL,{
    method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({
      grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion
    }).toString(),
    signal:AbortSignal.timeout(12000)
  });
  if(!response.ok)throw Error("firebase_oauth_http_"+response.status);
  const token=(await response.json()) as {access_token?:unknown;token_type?:unknown;expires_in?:unknown;};
  if(typeof token.access_token!=="string"||token.access_token.length<20||
    token.access_token.length>4096||token.token_type!=="Bearer"||
    !Number.isFinite(Number(token.expires_in))||Number(token.expires_in)<60)
    throw Error("firebase_oauth_invalid_response");
  if(!transport.fetcher){
    cachedAccess={identity,token:token.access_token,
      expiresAt:now+Math.max(0,Math.min(3000,Number(token.expires_in))-120)*1000};
  }
  return token.access_token;
}
/**
 * Explicitly scoped, privacy-neutral data-only FCM notification.
 * No learner identity, marks, school name, URL or arbitrary push payload.
 * Never log token, OAuth credentials or provider response content.
 */
export async function sendFcmTeacherReminder(
  env:Env,token:string,category:FcmCategory,transport:Transport={}
):Promise<FcmSendResult>{
  if(env.SMART_PUSH_DELIVERY_ENABLED!=="true"||
      env.SMART_REMINDERS_ENABLED!=="true"||
      env.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED!=="true"||
      !smartPushPilotScope(env))
    return {ok:false,permanent:true,code:"delivery_disabled",status:0};
  if(!FCM_DEVICE_TOKEN.test(token)||!["attendance","sba"].includes(category))
    return {ok:false,permanent:true,code:"invalid_target",status:0};
  const account=parseFirebaseServiceAccount(env);
  const oauth=await oauthToken(account,transport);
  const endpoint="https://fcm.googleapis.com/v1/projects/"+account.project_id+"/messages:send";
  const response=await takeFetcher(transport)(endpoint,{
    method:"POST",
    headers:{"authorization":"Bearer "+oauth,"content-type":"application/json"},
    body:JSON.stringify({
      message:{
        token,
        data:{v:"1",category},
        android:{priority:"NORMAL",ttl:"3600s"}
      }
    }),
    signal:AbortSignal.timeout(12000)
  });
  if(response.ok){
    // HTTP 200 alone is insufficient. FCM must return a project-scoped
    // receipt identifying the accepted message. Never log the response.
    const receipt=await response.json().catch(()=>null) as {name?:unknown}|null;
    const prefix="projects/"+account.project_id+"/messages/";
    if(typeof receipt?.name!=="string"||!receipt.name.startsWith(prefix)||
       receipt.name.length<=prefix.length||receipt.name.length>512)
      return {ok:false,permanent:false,code:"fcm_invalid_receipt",status:response.status};
    return {ok:true,permanent:false,code:"accepted",status:response.status};
  }
  // A 401/403 is a misconfigured service account and MUST NOT revoke a device.
  // A 404 may indicate a wrong project, not necessarily an invalid token.
  // Do not revoke any device without a separately verified FCM UNREGISTERED code.
  return {ok:false,permanent:false,code:"fcm_http_"+response.status,status:response.status};
}
