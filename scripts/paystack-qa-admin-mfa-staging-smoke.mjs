// Protected, synthetic-only authenticated QA smoke; never run on production.
// Requires QA Administrator MFA previously enrolled by the password owner.
// Secrets, MFA challenge/setup, session cookies and response bodies are never logged.
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {fileURLToPath} from "node:url";

const WORKER="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";
const ORIGIN="https://edusentia-library-staging.pages.dev";
const EMAIL="qa.admin@example.test";
const TENANT="QA_EDUSENTIA_BILLING";
const COOKIE_PREFIX="__Host-edusentia_staging_session=";
const TOKEN="XXXX.DUMMY.TOKEN.XXXX"; // Official Cloudflare test Turnstile response, QA only.

export function sixDigitTotp(base32,timeMs=Date.now()){
  const secret=String(base32||"").replace(/=+$/,"").toUpperCase();
  if(!/^[A-Z2-7]{16,64}$/.test(secret))throw Error("A protected, valid QA authenticator seed is required");
  let bits=0,value=0;
  const bytes=[];
  for(const ch of secret){
    value=(value<<5)|"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
    bits+=5;
    if(bits>=8){bits-=8;bytes.push((value>>>bits)&255);}
    value&=(1<<bits)-1;
  }
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs/30000)));
  const digest=createHmac("sha1",Buffer.from(bytes)).update(counter).digest();
  const offset=digest.at(-1)&0x0f;
  const number=((digest[offset]&0x7f)*16777216)+(digest[offset+1]<<16)+
    (digest[offset+2]<<8)+digest[offset+3];
  return String(number%1000000).padStart(6,"0");
}

export async function smokeQaAdmin({
  email=EMAIL,tenantCode=TENANT,password,totpSecret,
  doFetch=fetch,now=Date.now
}){
  if(email!==EMAIL||tenantCode!==TENANT||
      typeof password!=="string"||password.length<16||
      !/^[A-Z2-7]{16,64}$/.test(String(totpSecret||"").toUpperCase()))
    throw Error("Protected synthetic QA Administrator credentials and authenticator seed are required");
  let cookie="";
  const send=async (path,options={})=>doFetch(new URL(path,WORKER),{
    redirect:"error",signal:AbortSignal.timeout(15000),
    method:options.method||"GET",
    headers:{origin:ORIGIN,accept:"application/json",
      ...(cookie?{cookie}:{}),...options.headers},
    body:options.body
  });
  const json=async response=>response.json().catch(()=>({}));
  try{
    const health=await send("/api/health");
    assert.equal(health.status,200,"The isolated staging API is not healthy");
    const info=await json(health);
    assert.match(String(info?.version||""),/teacher-staging/);

    const first=await send("/api/auth/login",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({email,password,tenantCode,turnstileToken:TOKEN})
    });
    assert.equal(first.status,200,"QA Administrator password authentication failed");
    const challenge=await json(first);
    assert.equal(challenge.mfaRequired,true,"Administrator must never bypass MFA");
    if(challenge.mode!=="verify")
      throw Error("Owner must complete QA authenticator enrollment before automated authenticated testing");
    assert.ok(challenge.challengeToken&&typeof challenge.challengeToken==="string");

    const response=await send("/api/auth/mfa/complete",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({challengeToken:challenge.challengeToken,code:sixDigitTotp(totpSecret,now())})
    });
    assert.equal(response.status,200,"Protected Administrator MFA verification failed");
    const completed=await json(response);
    assert.equal(completed.authenticated,true);
    assert.equal(completed.membership?.role,"system_admin");
    assert.equal(completed.membership?.tenantCode,TENANT);
    assert.equal(completed.session?.assuranceLevel,2);
    cookie=String(response.headers.get("set-cookie")||"").split(";")[0];
    assert.ok(cookie.startsWith(COOKIE_PREFIX)&&cookie.length>COOKIE_PREFIX.length);

    const session=await send("/api/session");
    assert.equal(session.status,200);
    const state=await json(session);
    assert.equal(state.authenticated,true);
    assert.equal(state.session?.assuranceLevel,2);
    assert.equal(state.membership?.tenantCode,TENANT);
    assert.equal(state.access?.mode,"restricted","Undeclared staging licence bypass");
    assert.equal(state.access?.reason,"awaiting_activation","No paid licence has been redeemed");

    const status=await send("/api/license/status");
    assert.equal(status.status,200);
    const licence=await json(status);
    assert.equal(licence.license?.status,"pending_activation");

    const blockedIdentity=await send("/api/compat/functions/admin-user-management",{
      method:"POST",headers:{"content-type":"application/json"},
      // Non-mutating request; should be blocked by licence gate before action dispatch.
      body:JSON.stringify({action:"list",payload:{}})
    });
    assert.equal(blockedIdentity.status,403,"School admin could reach user management without paid licence");
    assert.equal((await json(blockedIdentity)).error?.code,"school_access_restricted");
    const blockedBootstrap=await send("/api/bootstrap");
    assert.equal(blockedBootstrap.status,403,"School operations unlocked before licence activation");
    assert.equal((await json(blockedBootstrap)).error?.code,"school_access_restricted");
    const wrongOrigin=await send("/api/compat/functions/admin-user-management",{
      method:"POST",headers:{"content-type":"application/json",origin:"https://attacker.invalid"},
      body:JSON.stringify({action:"list",payload:{}})
    });
    assert.equal(wrongOrigin.status,403);
    assert.equal((await json(wrongOrigin)).error?.code,"origin_denied");

    return {ok:true,role:"system_admin",mfaLevel:2,
      licence:"pending_activation",businessWriteAccess:"blocked"};
  }finally{
    if(cookie){
      try{await send("/api/auth/logout",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});}
      catch{/* Any failed cleanup is reported by the success path only; never print credentials. */}
    }
  }
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=await smokeQaAdmin({
    password:process.env.PAYSTACK_QA_ADMIN_PASSWORD,
    totpSecret:process.env.PAYSTACK_QA_ADMIN_TOTP_SECRET
  });
  console.log("PASS: protected synthetic School Administrator MFA and restricted pending-licence staging checks.");
  if(process.env.GITHUB_STEP_SUMMARY){
    const {appendFileSync}=await import("node:fs");
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      "### Synthetic QA School Administrator MFA\n\nVerified MFA assurance level 2, pending-licence access denial, origin protection and user-management restriction. No Teacher identity or payment was created.\n");
  }
}
