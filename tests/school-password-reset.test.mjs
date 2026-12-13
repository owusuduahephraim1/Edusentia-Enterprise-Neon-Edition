import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const src=fs.readFileSync("worker/src/school-password-reset.ts","utf8");
const routes=fs.readFileSync("worker/src/platform-routes.ts","utf8");
const code=stripTypeScriptTypes(src,{mode:"transform"})
  .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const env={
 APP_ORIGIN:"https://owusuduahephraim1.github.io",
 ADDITIONAL_APP_ORIGINS:"https://app.edusentia.com",
 APPLICANT_SETUP_URL:"https://app.edusentia.com/applicant-setup.html",
 SESSION_PEPPER:"fake-pepper-not-live",RESEND_API_KEY:"fake-key-not-live",
 EMAIL_FROM:"Edusentia <no-reply@notify.edusentia.com>",
 SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:"true"
};
function load(logSink=console){
 const fake={console:logSink,AbortSignal,URL,Error,String,JSON,
  randomToken:()=>"ab".repeat(32),sha256Hex:async()=>"cd".repeat(32)};
 return vm.runInNewContext(code+
   "\n({passwordResetEnabled,adminPasswordResetLink,requestSchoolPasswordReset})",fake);
}
function sqlFixture(result){
 const calls=[];
 const sql=async(strings,...params)=>{
  const query=strings.join("?");
  calls.push({query,params});
  if(query.includes("issue_self_service_admin_password_reset"))return [{result}];
  if(query.includes("update platform.tenant_admin_handoff_tokens"))return [];
  throw Error("Unexpected SQL in synthetic test");
 };
 return {sql,calls};
}
test("Default deny, including test Turnstile, never queries DB or emails",async()=>{
 const {requestSchoolPasswordReset}=load(),s=sqlFixture({});
 let sends=0;
 for(const option of [
  {...env,SCHOOL_ADMIN_SELF_SERVICE_RESET_ENABLED:"false"},
  {...env,TURNSTILE_TEST_MODE:"true"}
 ]){
  await assert.rejects(requestSchoolPasswordReset(option,s.sql,"ABC-000001",
    "admin@alpha.example.test",async()=>{sends++;return {status:200};}),/not enabled/);
 }
 assert.equal(s.calls.length,0);assert.equal(sends,0);
});
test("Only an explicitly approved canonical HTTPS origin may be used",()=>{
 const {adminPasswordResetLink}=load();
 const url=adminPasswordResetLink(env,"secret-test-token");
 assert.match(url,/^https:\/\/app\.edusentia\.com\/admin-setup\.html\?token=/);
 for(const other of ["https://evil.example/applicant-setup.html",
  "http://app.edusentia.com/applicant-setup.html",
  "https://app.edusentia.com/unapproved.html"]){
  assert.throws(()=>adminPasswordResetLink({...env,APPLICANT_SETUP_URL:other},"token"));
 }
});
test("Unknown school is indistinguishable and never receives email",async()=>{
 const s=sqlFixture(null);const {requestSchoolPasswordReset}=load();
 let sends=0;
 const response=await requestSchoolPasswordReset(env,s.sql,"ABC-000001",
   "admin@alpha.example.test",async()=>{sends++;return {status:200};});
 assert.equal(response.accepted,true);assert.equal(sends,0);
 assert.equal(s.calls.length,1);
 assert(!JSON.stringify(response).includes("alpha"));
});
test("Known tenant uses registered recipient, single link and idempotent provider send",async()=>{
 const s=sqlFixture({school_name:"School Alpha",admin_email:"admin@alpha.example.test",tenant_code:"ABC-000001"});
 const {requestSchoolPasswordReset}=load(),requests=[];
 const response=await requestSchoolPasswordReset(env,s.sql,"ABC-000001",
   "admin@alpha.example.test",async(url,options)=>{
    requests.push({url,options});return {status:202};
   });
 assert.equal(response.accepted,true);assert.equal(requests.length,1);
 assert.equal(requests[0].url,"https://api.resend.com/emails");
 assert.equal(requests[0].options.redirect,"manual",
  "Cloudflare 2026-09-20 compatibility rejects redirect:error before send");
 assert.match(requests[0].options.headers["idempotency-key"],/^edusentia-admin-reset-/);
 const m=JSON.parse(requests[0].options.body);
 assert.equal(m.to[0],"admin@alpha.example.test");
 assert.equal(m.reply_to,"info@edusentia.com");
 assert.match(m.text,/single-use link within 30 minutes/);
 assert.match(m.text,/https:\/\/app\.edusentia\.com\/admin-setup\.html\?token=/);
 assert.equal(s.calls.length,1);
 assert(!JSON.stringify(response).includes("School Alpha"));
});
test("Resend HTTP failures create redacted operator evidence and invalidate the token",async()=>{
 for(const status of [401,403,422,429,503]){
  const s=sqlFixture({school_name:"Sensitive School",admin_email:"admin@alpha.example.test"});
  const events=[],sink={log:x=>events.push(x),error:x=>events.push(x)};
  const {requestSchoolPasswordReset}=load(sink);
  const r=await requestSchoolPasswordReset(env,s.sql,"ABC-000001",
   "admin@alpha.example.test",async()=>({status}));
  assert.equal(r.accepted,true);
  assert.equal(s.calls.length,2);
  assert.match(s.calls[1].query,/update platform\.tenant_admin_handoff_tokens/);
  assert.equal(events.length,1);
  assert.equal(JSON.parse(events[0]).code,"provider_http_"+status);
  assert.equal(JSON.parse(events[0]).outcome,"provider_failed");
  assert.doesNotMatch(events[0],/Sensitive School|admin@|example|token|secret|ABC-000001/i);
 }
});
test("Redirect responses are never followed and invalidate reset link",async()=>{
 const s=sqlFixture({school_name:"Synthetic School",admin_email:"admin@alpha.example.test"});
 const events=[],sink={log:x=>events.push(x),error:x=>events.push(x)};
 const {requestSchoolPasswordReset}=load(sink);
 let attempts=0;
 const result=await requestSchoolPasswordReset(env,s.sql,"ABC-000001",
  "admin@alpha.example.test",async(url,options)=>{
   attempts++;
   assert.equal(url,"https://api.resend.com/emails");
   assert.equal(options.redirect,"manual");
   return {status:302,headers:{location:"https://untrusted.example.invalid"}};
  });
 assert.equal(result.accepted,true);
 assert.equal(attempts,1);
 assert.equal(s.calls.length,2);
 assert.match(s.calls[1].query,/update platform[.]tenant_admin_handoff_tokens/);
 assert.equal(JSON.parse(events[0]).code,"provider_http_302");
 assert.doesNotMatch(events[0],/untrusted|admin@|token/i);
});
test("Transport failure logs a safe code with no provider body or token",async()=>{
 const events=[],sink={log:x=>events.push(x),error:x=>events.push(x)};
 const s=sqlFixture({school_name:"Secret School",admin_email:"admin@alpha.example.test"});
 const {requestSchoolPasswordReset}=load(sink);
 const r=await requestSchoolPasswordReset(env,s.sql,"ABC-000001",
  "admin@alpha.example.test",async()=>{throw Error("secret token in private error");});
 assert.equal(r.accepted,true);assert.equal(s.calls.length,2);
 assert.equal(events.length,1);
 assert.equal(JSON.parse(events[0]).code,"provider_transport_uncertain");
 assert.doesNotMatch(events[0],/admin@|private error|Secret School|token|password link/i);
});
test("Provider acceptance is logged without sender, recipient or reset URL",async()=>{
 const events=[],sink={log:x=>events.push(x),error:x=>events.push(x)};
 const s=sqlFixture({school_name:"School Alpha",admin_email:"admin@alpha.example.test"});
 const {requestSchoolPasswordReset}=load(sink);
 await requestSchoolPasswordReset(env,s.sql,"ABC-000001",
  "admin@alpha.example.test",async()=>({status:200}));
 assert.equal(s.calls.length,1);assert.equal(events.length,1);
 assert.equal(JSON.parse(events[0]).code,"provider_http_200");
 assert.equal(JSON.parse(events[0]).outcome,"provider_accepted");
 assert.doesNotMatch(events[0],/@|School Alpha|token|admin-setup/i);
});
test("Admin setup always consumes token BEFORE writing tenant credential",()=>{
 const consumed=routes.indexOf("const consumed=await sql"+String.fromCharCode(96)+
  "select platform.consume_tenant_admin_handoff");
 const changed=routes.indexOf("await tenantSql"+String.fromCharCode(96)+
  "select authn.platform_set_initial_password_by_email");
 assert(consumed>0&&changed>consumed);
 assert.match(routes,/authn\.login_challenges set used_at=coalesce/);
});
