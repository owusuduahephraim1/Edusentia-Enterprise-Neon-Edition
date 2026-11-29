// Protected QA-only staging Teacher Library login smoke.
// Uses synthetic @example.test credentials supplied by GitHub environment secrets.
// Never print passwords, session cookies, response bodies, pupils or personal data.
import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";

const WORKER="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";
const ORIGIN="https://edusentia-library-staging.pages.dev";
const COOKIE="__Host-edusentia_staging_session=";
const SYNTHETIC_EMAIL=/^[^@\s]+@example\.(test|invalid)$/i;

export async function smokeAuthenticatedTeacher({
  email,password,tenantCode,doFetch=fetch
}){
  if(!SYNTHETIC_EMAIL.test(email||"")||
     !/^QA_[A-Z0-9_-]{2,31}$/.test(tenantCode||"")||
     typeof password!=="string"||password.length<12)
    throw Error("Only an explicitly configured synthetic QA teacher account is permitted");
  let cookie="";
  const send=async(path,options={})=>{
    const response=await doFetch(new URL(path,WORKER),{
      redirect:"error",
      signal:AbortSignal.timeout(15000),
      ...options,
      headers:{
        origin:ORIGIN,"accept":"application/json",
        ...(cookie?{cookie}:{}),
        ...options.headers
      }
    });
    return response;
  };
  try{
    const login=await send("/api/auth/login",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({email,password,tenantCode,turnstileToken:"XXXX.DUMMY.TOKEN.XXXX"})
    });
    assert.equal(login.status,200,"Synthetic teacher login requires an active QA database");
    const data=await login.json();
    assert.equal(data?.authenticated,true,"Synthetic teacher login must return a session");
    assert.equal(data?.membership?.tenantCode,tenantCode);
    assert.ok(["class_teacher","subject_teacher"].includes(data?.membership?.role),
      "QA user is not an assigned teacher");
    cookie=String(login.headers.get("set-cookie")||"").split(";")[0];
    assert.ok(cookie.startsWith(COOKIE)&&cookie.length>COOKIE.length,
      "Staging must issue an isolated authenticated session cookie");
    const session=await send("/api/session");
    assert.equal(session.status,200);
    const active=await session.json();
    assert.equal(active?.authenticated,true);
    assert.equal(active?.membership?.tenantCode,tenantCode);
    const context=await send("/api/teaching-library/context");
    assert.equal(context.status,200,"Authenticated teacher cannot access their QA workspace");
    const workspace=await context.json();
    assert.equal(workspace?.ok,true);
    assert.equal(typeof workspace?.result?.settings?.enabled,"boolean");
    assert.ok(Array.isArray(workspace?.result?.assignments),
      "QA class/subject assignment list was not returned");
    assert.ok(workspace.result.assignments.length>=1,
      "QA teacher needs at least one synthetic class and subject assignment");
    const forbidden=await send("/api/teaching-library/action/configure",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({enabled:true})
    });
    assert.equal(forbidden.status,403,
      "An assigned teacher must never enable their own school module");
    return {ok:true,checks:6,role:data.membership.role,
      notice:"Synthetic-only authenticated Teacher Library smoke; no production data accessed"};
  }finally{
    if(cookie)await send("/api/auth/logout",{
      method:"POST",headers:{"content-type":"application/json"},body:"{}"
    }).catch(()=>{});
  }
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=await smokeAuthenticatedTeacher({
    email:process.env.TEACHER_STAGING_QA_TEACHER_EMAIL,
    password:process.env.TEACHER_STAGING_QA_TEACHER_PASSWORD,
    tenantCode:process.env.TEACHER_STAGING_QA_TENANT_CODE
  });
  console.log(JSON.stringify(result));
}
