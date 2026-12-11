import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const source=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
const js=stripTypeScriptTypes(source,{mode:"transform"})
  .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const registrationId="22222222-2222-4222-8222-222222222222"; // Entirely synthetic; no production registrations.
const verifiedEmail="contact@example.test";
const token="bc".repeat(32);
const env=Object.freeze({
  SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
  RESEND_API_KEY:"synthetic-provider-key",EMAIL_FROM:"Edusentia QA <qa@example.test>",
  SESSION_PEPPER:"synthetic-pepper",APP_ORIGIN:"https://app.edusentia.com",
  APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html"
});
function harness(queries,overrides={}){
  const writes=[],sent=[],reads=[],warnings=[];
  const mocks={
    URL,Response,Request,AbortSignal,Error,Object,String,Date,Number,Boolean,JSON,
    encodeURIComponent,console:{warn(v){warnings.push(v);}},
    randomToken:()=>token,sha256Hex:async()=> "ab".repeat(32),
    readJson:async request=>request.payload,
    verifyTurnstile:async()=>{},
    passwordHash:async()=>({hash:"synthetic",salt:"synthetic"}),
    verifyPassword:async()=>true,
    cookieValue:()=>" ",
    json:(body,status)=>({body,status}),
    error:(code,message,status)=>({body:{error:{code,message}},status}),
    fetch:async(url,opt)=>{sent.push({url,opt});return {ok:true,status:200};}
  };
  const {handleApplicantOnboarding}=vm.runInNewContext(js+
    "\n({handleApplicantOnboarding})",mocks,{filename:"applicant-legacy-pending-claim.cjs"});
  let n=0;
  const sql=async(strings,...args)=>{
    const query=strings.join("?").replace(/\s+/g," ").trim().toLowerCase();
    reads.push({query,args});
    if(query.startsWith("insert ")||query.startsWith("update "))writes.push({query,args});
    if(n>=queries.length)throw Error("Unexpected extra SQL call: "+query.slice(0,160));
    const item=queries[n++];
    if(!query.includes(item.contains))throw Error("Wrong SQL step: "+query.slice(0,140));
    return item.rows??[];
  };
  return {sent,writes,reads,warnings,queryCount:()=>n,
    execute:(payload,partial={})=>handleApplicantOnboarding({
      url:"https://api.edusentia.com/api/public/applicant/resend",method:"POST",
      payload:{email:verifiedEmail,turnstileToken:"synthetic-turnstile",...payload}
    },{...env,...overrides,...partial},sql,"synthetic-request-id")};
}
test("pending legacy registration gets a single verified-email invitation, never admin access",async()=>{
  const h=harness([
    {contains:"from platform.registration_applicant_accounts a",rows:[]},
    {contains:"from platform.school_registrations r",rows:[{registration_id:registrationId,school_name:"Synthetic School"}]},
    {contains:"insert into platform.registration_applicant_accounts",rows:[{registration_id:registrationId}]}
  ]);
  const result=await h.execute({});
  assert.equal(result.status,202);
  assert.equal(result.body.accepted,true);
  assert.equal(h.sent.length,1);
  assert.equal(h.writes.length,1);
  assert.match(h.writes[0].query,/on conflict \(registration_id\) do nothing/);
  assert.match(h.writes[0].query,/r.status='pending'/);
  assert.match(h.writes[0].query,/lower\(btrim\(r.contact_email\)\)/);
  assert(!JSON.stringify(result).includes(token),"No secrets returned to applicant");
  const payload=JSON.parse(h.sent[0].opt.body);
  assert.deepEqual(Array.from(payload.to),[verifiedEmail]);
  assert.match(payload.text,/create your password/);
  const u=new URL(payload.text.match(/https:\/\/\S+/)?.[0]??"https://wrong.invalid");
  assert.equal(u.origin,"https://app.edusentia.com");
  assert.equal(u.pathname,"/applicant-setup.html");
  assert.equal(u.searchParams.get("token"),token);
  assert.equal(h.warnings.length,0);
});
test("ambiguous multiple legacy registrations do not leak or send verification to an unspecified school",async()=>{
  const h=harness([
    {contains:"from platform.registration_applicant_accounts a",rows:[]},
    {contains:"from platform.school_registrations r",rows:[
      {registration_id:registrationId,school_name:"A"},
      {registration_id:"11111111-1111-4111-8111-111111111111",school_name:"B"}
    ]}
  ]);
  const result=await h.execute({});
  assert.equal(result.status,202);
  assert.equal(h.sent.length,0);
  assert.equal(h.writes.length,0);
});
test("registered applicant resend supports cooldown and recovery after 24 hours",async()=>{
  const h=harness([
    {contains:"from platform.registration_applicant_accounts a",rows:[{registration_id:registrationId,school_name:"School"}]},
    {contains:"update platform.registration_applicant_accounts",rows:[{registration_id:registrationId}]}
  ]);
  const result=await h.execute({registrationId});
  assert.equal(result.status,202);
  assert.equal(h.sent.length,1);
  assert.equal(h.writes.length,1);
  assert.match(h.writes[0].query,/verification_sent_at<now\(\)-interval '24 hours'/);
  assert.match(h.writes[0].query,/verification_sent_at<now\(\)-interval '90 seconds'/);
  assert.match(h.writes[0].query,/verification_expires_at=now\(\)\+interval '30 minutes'/);
});
test("unverified and closed applications cannot be approved via the public resend API",async()=>{
  const h=harness([
    {contains:"from platform.registration_applicant_accounts a",rows:[]},
    {contains:"from platform.school_registrations r",rows:[]}
  ]);
  const result=await h.execute({registrationId});
  assert.equal(result.status,202);
  assert.equal(h.sent.length,0);
  assert.equal(h.writes.length,0);
});
test("disabled applicant flag or disabled licence gate blocks before SQL writes",async()=>{
  for(const overrides of [
    {SCHOOL_APPLICANT_LOGIN_ENABLED:"false"},
    {SCHOOL_ACCESS_GATE_ENABLED:"false"}
  ]){
    const h=harness([],overrides);
    const result=await h.execute({});
    assert.equal(result.status,503);
    assert.equal(h.queryCount(),0);
  }
});
test("email resend cannot select another recipient and invalid reference remains generic",async()=>{
  const h=harness([]);
  const result=await h.execute({registrationId:"not-an-id"});
  assert.equal(result.status,202);
  assert.equal(h.sent.length,0);
  assert.equal(h.queryCount(),0);
});
test("new applicant claim response never exposes a verification token or privileged mutation",async()=>{
  const h=harness([
    {contains:"from platform.registration_applicant_accounts a",rows:[]},
    {contains:"from platform.school_registrations r",rows:[{registration_id:registrationId,school_name:"Synthetic School"}]},
    {contains:"insert into platform.registration_applicant_accounts",rows:[{registration_id:registrationId}]}
  ]);
  const result=await h.execute({});
  assert.equal(result.status,202);
  assert(!JSON.stringify(result).includes(token));
  assert(!h.reads.some(x=>x.query.includes("approve_registration")||x.query.includes("platform_initialize_tenant")));
});
test("registration modal differentiates email setup from legacy manual alert",()=>{
  const html=fs.readFileSync("frontend/index.html","utf8");
  const app=fs.readFileSync("frontend/app.js","utf8");
  assert.match(html,/id="registrationSuccessTitle"/);
  assert.match(html,/id="registrationSuccessNote"/);
  assert.match(html,/id="registrationRecoveryLink"/);
  assert.match(app,/result\?\.emailVerificationRequired===true/);
  assert.match(app,/A single-use link has been sent/);
  assert.match(app,/applicant-status\.html/);
  assert.match(app,/Do not submit a duplicate registration/);
});
