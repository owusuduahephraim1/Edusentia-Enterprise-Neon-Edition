import test from "node:test";
import assert from "node:assert/strict";
import {assertQaOnly,qaTotp,runGhanaStage3StagingPilot,GHANA_QA_WORKER,GHANA_QA_ORIGIN}
  from "../scripts/ghana-stage3-staging-authenticated-smoke.mjs";

const studentId="00000000-0000-4000-8000-000000000010";
const seed="GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const qa={tenantCode:"QA_STAGING_001",studentId,
  adminEmail:"ghana-admin@example.test",adminPassword:"synthetic-secret-password-admin",
  principalEmail:"ghana-principal@example.invalid",principalPassword:"synthetic-secret-password-principal",
  adminTotpSecret:seed,principalTotpSecret:seed,enableWrites:"yes-qa-only"};
test("synthetic-only staging gate refuses production-like schools, emails and credentials",()=>{
  assert.equal(assertQaOnly(qa),true);
  const negatives=[
    {tenantCode:"NIS-000001"}, {tenantCode:"EDUSENTIA_PRODUCTION"},
    {adminEmail:"teacher@realschool.edu.gh"},{principalEmail:qa.adminEmail},
    {adminPassword:"short"},{principalPassword:"short"},
    {enableWrites:"true"},{enableWrites:""},{studentId:"not-a-uuid"}
  ];
  for(const override of negatives){
    assert.throws(()=>assertQaOnly({...qa,...override}),/synthetic/);
  }
});
test("synthetic QA TOTP generation follows RFC 6238 counter and 6-digit format",()=>{
  assert.equal(qaTotp(seed,59000),"287082");
  assert.match(qaTotp(seed),/^\d{6}$/);
  assert.throws(()=>qaTotp("not-a-valid-otp-seed"),/seed/);
});
test("Ghana staging acceptance tests two MFA officers, opt-in, ACL, correction conflict and WAEC disclaimer",async()=>{
  const requests=[],cookieAdmin= "stage_admin",cookiePrincipal="stage_principal",evidenceId=
    "00000000-0000-4000-8000-000000000011";
  let profile={schemaVersion:1,revision:0,ownership:"unconfigured",levels:[],
    school:{},curriculumBindings:[],assessmentPolicies:[],evidence:[]};
  let record=null;
  const json=(obj,status=200,headers={})=>
    new Response(JSON.stringify(obj),{status,headers:{"content-type":"application/json",...headers}});
  const role=options=>{
    const header=options.headers?.cookie||"";
    return header.includes(cookieAdmin)?"system_admin":
      header.includes(cookiePrincipal)?"principal":null;
  };
  const fetcher=async (url,options)=>{
    assert.equal(url.origin,GHANA_QA_WORKER);
    assert.equal(options.headers.origin,GHANA_QA_ORIGIN);
    assert.equal(options.redirect,"error");
    const path=url.pathname,acting=role(options);
    const body=options.body?JSON.parse(options.body):null;
    requests.push({path,acting,method:options.method});
    if(path==="/api/auth/login"){
      assert.equal(body.tenantCode,qa.tenantCode);
      assert.equal(body.turnstileToken,"XXXX.DUMMY.TOKEN.XXXX");
      const target=body.email===qa.adminEmail?"system_admin":"principal";
      return json({mfaRequired:true,mode:"enroll",challengeToken:"QA_CHALLENGE_"+target,
        setup:{secret:seed}});
    }
    if(path==="/api/auth/mfa/complete"){
      assert.match(body.code,/^\d{6}$/);
      const target=body.challengeToken.slice("QA_CHALLENGE_".length);
      return json({authenticated:true,
        membership:{role:target,tenantCode:qa.tenantCode},session:{assuranceLevel:2}},
        200,{"set-cookie":"__Host-edusentia_staging_session="+
          (target==="system_admin"?cookieAdmin:cookiePrincipal)+"; Path=/; HttpOnly; Secure"});
    }
    if(path==="/api/auth/logout")return json({ok:true});
    if(path==="/api/ghana/profile"&&options.method==="GET"){
      if(!acting)return json({error:"unauthorized"},401);
      return json({ok:true,profile});
    }
    if(path==="/api/ghana/profile"&&options.method==="POST"){
      if(acting!=="system_admin")return json({error:"forbidden"},403);
      assert.equal(body.revision,profile.revision);
      profile={...body.profile,revision:profile.revision+1};
      return json({ok:true,profile});
    }
    if(path==="/api/ghana/cass-evidence"&&options.method==="GET"){
      if(!acting)return json({error:"unauthorized"},401);
      if(profile.cassPilot?.enabled!==true)return json({error:"inactive"},403);
      return json({ok:true,result:{waec_portal_verified:false,
        official_eligibility:"not_determined",
        records:record?[{...record,event_count:3}]:[]}});
    }
    if(path==="/api/ghana/cass-evidence"&&options.method==="POST"){
      if(!acting)return json({error:"unauthorized"},401);
      if(body.action==="create"){
        if(acting!=="system_admin")return json({error:"forbidden"},403);
        record={id:evidenceId,review_state:"draft",revision:1};
        return json({ok:true,result:record});
      }
      if(body.action==="submit"){
        if(acting!=="system_admin")return json({error:"forbidden"},403);
        record={...record,revision:2,review_state:"submitted"};
        return json({ok:true,result:record});
      }
      if(body.action==="review"){
        if(acting!=="principal")return json({error:"forbidden"},403);
        record={...record,revision:3,review_state:"school_reviewed",
          waec_portal_verified:false,official_eligibility:"not_determined"};
        return json({ok:true,result:record});
      }
      if(body.action==="revise")return json({error:"conflict"},409);
    }
    throw Error("Unexpected synthetic HTTP call "+path);
  };
  const result=await runGhanaStage3StagingPilot({...qa,doFetch:fetcher});
  assert.equal(result.ok,true);
  assert.equal(result.environment,"synthetic_qa_only");
  assert.equal(record.review_state,"school_reviewed");
  assert.equal(profile.cassPilot.enabled,true);
  assert.equal(requests.filter(x=>x.path==="/api/auth/mfa/complete").length,2);
  assert.equal(requests.filter(x=>x.path==="/api/auth/logout").length,2);
  assert.ok(requests.every(x=>!x.path.includes("production")));
});
