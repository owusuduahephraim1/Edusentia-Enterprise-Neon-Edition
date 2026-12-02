// Ghana CASS staging acceptance through the REAL Worker HTTP endpoints.
// Fail-closed: ONLY a clean synthetic QA tenant on the preapproved staging host.
// No production credentials, school records, screenshots, MFA seeds or bodies in logs.
// Execute only after the independent complete-DB synthetic-data guard has passed.
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {fileURLToPath} from "node:url";

export const GHANA_QA_WORKER="https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev";
export const GHANA_QA_ORIGIN="https://edusentia-library-staging.pages.dev";
const COOKIE_NAME="__Host-edusentia_staging_session=";
const QA_EMAIL=/^[^@\s]+@example\.(?:test|invalid)$/i;
const QA_CODE=/^QA_[A-Z0-9_-]{2,31}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertQaOnly({tenantCode,studentId,adminEmail,principalEmail,
  adminPassword,principalPassword,enableWrites}){
  if(!QA_CODE.test(tenantCode||"")||!UUID.test(studentId||"")||
     !QA_EMAIL.test(adminEmail||"")||!QA_EMAIL.test(principalEmail||"")||
     String(adminEmail).toLowerCase()===String(principalEmail).toLowerCase()||
     typeof adminPassword!=="string"||adminPassword.length<12||
     typeof principalPassword!=="string"||principalPassword.length<12||
     enableWrites!=="yes-qa-only")
    throw Error("Ghana pilot requires two separate synthetic @example.test or @example.invalid MFA identities, a QA_ tenant, a synthetic learner UUID and an explicit QA-only write opt-in");
  return true;
}
function decodeBase32(value){
  const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const input=String(value||"").replace(/=+$/,"").replace(/\s+/g,"").toUpperCase();
  if(!/^[A-Z2-7]{16,128}$/.test(input))throw Error("Synthetic MFA seed unavailable or invalid");
  let acc=0,bits=0;const bytes=[];
  for(const char of input){
    const n=alphabet.indexOf(char);
    if(n<0)throw Error("Synthetic MFA seed is invalid");
    acc=(acc<<5)|n;bits+=5;
    if(bits>=8){bits-=8;bytes.push((acc>>>bits)&255);}
  }
  return Buffer.from(bytes);
}
export function qaTotp(seed,epoch=Date.now()){
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(epoch/30000)));
  const mac=createHmac("sha1",decodeBase32(seed)).update(counter).digest();
  const o=mac.at(-1)&15;
  const code=(mac.readUInt32BE(o)&0x7fffffff)%1_000_000;
  return String(code).padStart(6,"0");
}
export async function runGhanaStage3StagingPilot({
  tenantCode,studentId,adminEmail,adminPassword,adminTotpSecret,
  principalEmail,principalPassword,principalTotpSecret,enableWrites,
  doFetch=fetch
}){
  assertQaOnly({tenantCode,studentId,adminEmail,principalEmail,
    adminPassword,principalPassword,enableWrites});
  const agent=(role)=>({role,cookie:""});
  const admin=agent("system_admin"),principal=agent("principal");
  async function request(who,path,method="GET",body){
    // Never follow redirects to a different Worker or a production hostname.
    const url=new URL(path,GHANA_QA_WORKER);
    assert.equal(url.origin,GHANA_QA_WORKER);
    const response=await doFetch(url,{
      method,redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{origin:GHANA_QA_ORIGIN,accept:"application/json",
        ...(body!==undefined?{"content-type":"application/json"}:{}),
        ...(who?.cookie?{cookie:who.cookie}:{})},
      ...(body!==undefined?{body:JSON.stringify(body)}:{})
    });
    return response;
  }
  async function expectStatus(who,path,method,body,status){
    const res=await request(who,path,method,body);
    assert.equal(res.status,status,"Unexpected staging endpoint authorization");
    return res;
  }
  async function loginMfa(who,email,password,storedSeed){
    const login=await expectStatus(null,"/api/auth/login","POST",{
      email,password,tenantCode,turnstileToken:"XXXX.DUMMY.TOKEN.XXXX"
    },200);
    const challenge=await login.json();
    assert.equal(challenge.mfaRequired,true,
      "QA leadership login must never receive an MFA-bypass session");
    assert.ok(["enroll","verify"].includes(challenge.mode));
    assert.equal(typeof challenge.challengeToken,"string");
    // New synthetic QA enrollment may return a one-time seed. Returning users
    // must use their GitHub-encrypted QA-only MFA seed. Never print either.
    const seed=challenge.mode==="enroll"?challenge.setup?.secret:storedSeed;
    const completed=await expectStatus(null,"/api/auth/mfa/complete","POST",{
      challengeToken:challenge.challengeToken,code:qaTotp(seed)
    },200);
    const identity=await completed.json();
    assert.equal(identity.authenticated,true);
    assert.equal(identity.membership?.tenantCode,tenantCode);
    assert.equal(identity.membership?.role,who.role);
    assert.equal(Number(identity.session?.assuranceLevel),2,
      "The QA session must be verified at MFA assurance level 2");
    who.cookie=String(completed.headers.get("set-cookie")||"").split(";")[0];
    assert.ok(who.cookie.startsWith(COOKIE_NAME)&&who.cookie.length>COOKIE_NAME.length);
  }
  const path="/api/ghana/cass-evidence?student_id="+encodeURIComponent(studentId)+"&exam_year=2027";
  try{
    await expectStatus(null,path,"GET",undefined,401);
    await loginMfa(admin,adminEmail,adminPassword,adminTotpSecret);
    await loginMfa(principal,principalEmail,principalPassword,principalTotpSecret);

    // A Principal may read the Ghana profile but never change activation.
    const profileResponse=await expectStatus(admin,"/api/ghana/profile","GET",undefined,200);
    const existing=(await profileResponse.json()).profile;
    assert.equal(Number.isSafeInteger(Number(existing?.revision)),true);
    const base={...existing,ownership:"private",levels:[...new Set([...(existing?.levels||[]),"SHS"])]};
    await expectStatus(principal,"/api/ghana/profile","POST",{
      revision:existing.revision,profile:base
    },403);

    // Explicitly prove the disabled state, even if a previous QA pass enabled it.
    let revision=Number(existing.revision);
    let p={...base,cassPilot:{enabled:false,policyReference:"",approvalReference:""}};
    let save=await expectStatus(admin,"/api/ghana/profile","POST",{
      revision,profile:p
    },200);
    p=(await save.json()).profile;revision=p.revision;
    await expectStatus(admin,path,"GET",undefined,403);

    // These are synthetic QA labels, not school or DPC approvals.
    p={...p,cassPilot:{enabled:true,
      policyReference:"QA-ONLY-PRIVACY-RETENTION-TEST-2027",
      approvalReference:"QA-ONLY-SCHOOL-APPROVAL-TEST-2027"}};
    save=await expectStatus(admin,"/api/ghana/profile","POST",{
      revision,profile:p
    },200);
    p=(await save.json()).profile;
    assert.equal(p.cassPilot?.enabled,true);

    // Read the test learner; fail closed if this is not a synthetic QA database.
    const ready=await expectStatus(admin,path,"GET",undefined,200);
    const initial=(await ready.json()).result;
    assert.equal(initial?.waec_portal_verified,false);
    assert.equal(initial?.official_eligibility,"not_determined");

    const period="QA"+Date.now().toString(36).toUpperCase();
    const data={form_level:1,period_code:period,subject_code:"ENG",
      evidence_kind:"local_assessment",evidence_status:"present",
      reference_label:"Synthetic QA register only",notes:"Synthetic staging test. No school scores."};
    const payload={student_id:studentId,exam_year:2027,data};
    await expectStatus(principal,"/api/ghana/cass-evidence","POST",{action:"create",payload},403);
    const created=await expectStatus(admin,"/api/ghana/cass-evidence","POST",{
      action:"create",payload
    },200);
    const first=(await created.json()).result;
    assert.equal(first?.review_state,"draft");
    assert.ok(UUID.test(first?.id||""));
    const submitted=await expectStatus(admin,"/api/ghana/cass-evidence","POST",{
      action:"submit",payload:{id:first.id,expected_revision:first.revision}
    },200);
    const pending=(await submitted.json()).result;
    await expectStatus(admin,"/api/ghana/cass-evidence","POST",{
      action:"review",payload:{id:first.id,expected_revision:pending.revision}
    },403);
    const reviewed=await expectStatus(principal,"/api/ghana/cass-evidence","POST",{
      action:"review",payload:{id:first.id,expected_revision:pending.revision}
    },200);
    const done=(await reviewed.json()).result;
    assert.equal(done.review_state,"school_reviewed");
    assert.equal(done.waec_portal_verified,false);
    assert.equal(done.official_eligibility,"not_determined");
    await expectStatus(admin,"/api/ghana/cass-evidence","POST",{
      action:"revise",payload:{id:first.id,expected_revision:1,reason:"Stale QA edit",
        data}
    },409);

    const readback=await expectStatus(principal,path,"GET",undefined,200);
    const summary=(await readback.json()).result;
    assert.ok(summary?.records?.some(x=>x.id===first.id&&
      x.review_state==="school_reviewed"&&x.event_count>=3));
    assert.equal(summary?.waec_portal_verified,false);
    return {ok:true,checks:14,environment:"synthetic_qa_only",
      notice:"Staging test passed. School records and the production Worker were not accessed. QA evidence is retained in the isolated staging database for inspection."};
  }finally{
    for(const who of [admin,principal]){
      if(who.cookie)await request(who,"/api/auth/logout","POST",{}).catch(()=>{});
      who.cookie="";
    }
  }
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const result=await runGhanaStage3StagingPilot({
    tenantCode:process.env.TEACHER_STAGING_QA_TENANT_CODE,
    studentId:process.env.GHANA_STAGE3_QA_STUDENT_ID,
    adminEmail:process.env.GHANA_STAGE3_QA_ADMIN_EMAIL,
    adminPassword:process.env.GHANA_STAGE3_QA_ADMIN_PASSWORD,
    adminTotpSecret:process.env.GHANA_STAGE3_QA_ADMIN_TOTP_SECRET,
    principalEmail:process.env.GHANA_STAGE3_QA_PRINCIPAL_EMAIL,
    principalPassword:process.env.GHANA_STAGE3_QA_PRINCIPAL_PASSWORD,
    principalTotpSecret:process.env.GHANA_STAGE3_QA_PRINCIPAL_TOTP_SECRET,
    enableWrites:process.env.GHANA_STAGE3_QA_WRITE_CONFIRMATION
  });
  console.log(JSON.stringify(result));
}
