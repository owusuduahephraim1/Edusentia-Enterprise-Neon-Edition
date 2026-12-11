import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

// Regression for the real staging Neon schema, where 0025j is installed but
// tenant_control.public_school_code (0025n) is not. No credentials or networks.
const source=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
const js=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const token="bc".repeat(32),id="11111111-1111-4111-8111-111111111111";
const baseEnv=Object.freeze({
  SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
  SESSION_PEPPER:"synthetic-only-32-byte-qa-session-pepper",
  APP_ORIGIN:"https://edusentia-library-staging.pages.dev",
  TURNSTILE_TEST_MODE:"true",
  PAYSTACK_MODE:"disabled",BILLING_CHECKOUT_ENABLED:"false",
  PAYSTACK_LIVE_APPROVED:"false"
});
function makeHarness(){
  const queries=[];
  const context={URL,Date,Error,Object,String,Number,Boolean,JSON,encodeURIComponent,
    Request,Response,AbortSignal,
    readJson:async req=>req.payload,
    verifyTurnstile:async()=>{},
    randomToken:()=>token,
    sha256Hex:async()=> "ab".repeat(32),
    verifyPassword:async()=>true,
    cookieValue:()=>token,
    json:(body,status=200,headers={})=>({body,status,headers}),
    error:(code,message,status)=>({body:{error:{code,message}},status})
  };
  const {handleApplicantOnboarding}=vm.runInNewContext(
    js+"\n({handleApplicantOnboarding})",context
  );
  const record={registration_id:id,email_normalized:"qa@example.test",
    verified_at:"2026-12-11T00:00:00Z",password_hash:"synthetic-hash",
    password_salt:"synthetic-salt",status:"pending",school_name:"QA School",
    tenant_code:null,public_school_code:null,database_state:null};
  const sql=async(strings,...params)=>{
    const q=strings.join("?").replace(/\s+/g," ").toLowerCase();
    queries.push({sql:q,params});
    if(q.startsWith("select"))return [record];
    if(q.startsWith("update"))return [];
    throw Error("Unexpected synthetic QA SQL query");
  };
  const call=async(path,method,payload={})=>handleApplicantOnboarding({
    url:"https://edusentia-enterprise-neon-api-staging.example.test"+path,
    method,payload
  },baseEnv,sql,"qa-req-no-secrets");
  return {queries,call};
}
test("verified applicant login uses optional school-code metadata and issues applicant-only session",async()=>{
  const h=makeHarness();
  const result=await h.call("/api/public/applicant/login","POST",{
    email:"qa@example.test",password:"synthetic-password-never-used",turnstileToken:"dummy"
  });
  assert.equal(result.status,200);
  assert.equal(result.body.ok,true);
  assert.equal(result.body.session.applicantOnly,true);
  assert.equal(result.body.session.publicSchoolCode,null);
  assert.equal(result.body.session.readyToSignIn,false);
  assert.match(result.headers["set-cookie"],/^__Host-edusentia_applicant_session=/);
  assert.match(h.queries[0].sql,/to_jsonb\(tc\)->>'public_school_code'/);
  assert.doesNotMatch(h.queries[0].sql,/\btc\.public_school_code\b/);
  assert.equal(h.queries.filter(x=>x.sql.startsWith("update")).length,1);
  assert.ok(h.queries.every(x=>!x.sql.includes("approve_registration")));
});
test("applicant session lookup remains compatible with missing code column",async()=>{
  const h=makeHarness();
  const result=await h.call("/api/public/applicant/session","GET");
  assert.equal(result.status,200);
  assert.equal(result.body.session.applicantOnly,true);
  assert.match(h.queries[0].sql,/to_jsonb\(tc\)->>'public_school_code'/);
  assert.doesNotMatch(h.queries[0].sql,/\btc\.public_school_code\b/);
  assert.equal(h.queries.length,1);
});
test("unverified or invalid login is not granted any school access",async()=>{
  const h=makeHarness();
  const result=await h.call("/api/public/applicant/login","POST",{
    email:"invalid",password:"synthetic",turnstileToken:"dummy"
  });
  assert.equal(result.status,401);
  assert.equal(h.queries.length,0);
});
