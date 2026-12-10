import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {stripTypeScriptTypes} from "node:module";
import vm from "node:vm";

// In-memory-only test of actual Worker handler, with mock Resend and Turnstile.
// This is NOT a live deliverability or isolated Neon staging acceptance test.
const raw=readFileSync("worker/src/applicant-onboarding.ts","utf8");
const code=stripTypeScriptTypes(raw,{mode:"transform"})
  .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const UUID="11111111-2222-4333-8444-555555555555";
const EMAIL="test-registrar@synthetic.example.test";
const PASSWORD="SyntheticPassword1234";
const sha=s=>createHash("sha256").update(String(s)).digest("hex");
const env={
 SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true",
 RESEND_API_KEY:"synthetic-resend-key",EMAIL_FROM:"Test <sender@verified.example.test>",
 APPLICANT_SETUP_URL:"https://qa.example.test/applicant-setup.html",
 APP_ORIGIN:"https://qa.example.test",ADDITIONAL_APP_ORIGINS:"",
 SESSION_PEPPER:"fixture-pepper"
};
function harness(override={}){
 const state={school:null,account:null,emails:[],turnstile:[],mutations:0};
 let generated=0;
 const sql=(strings,...values)=>{
  const q=strings.reduce((a,s,i)=>a+s+(i<values.length?"?":""),"").replace(/\s+/g," ").trim();
  const command={q,values};
  if(q.startsWith("insert into platform."))return command;
  if(q.startsWith("select r.school_name,a.email_normalized,a.verification_expires_at"))
    return Promise.resolve(state.account?.verification_token_hash===values[0]&&!state.account.verified_at?
      [{school_name:state.school.school_name,email_normalized:state.account.email_normalized,
        verification_expires_at:"2026-12-09T12:30:00Z"}]:[]);
  if(q.startsWith("update platform.registration_applicant_accounts")&&q.includes("set verified_at=now()")){
    if(!state.account||state.account.verified_at||state.account.verification_token_hash!==values[2])
      return Promise.resolve([]);
    state.account.verified_at="2026-12-09T12:00:00Z";
    state.account.password_hash=values[0];state.account.password_salt=values[1];
    state.account.verification_token_hash=null;
    state.mutations++;
    return Promise.resolve([{registration_id:UUID,email_normalized:EMAIL}]);
  }
  if(q.startsWith("select a.*,r.school_name,r.status,tc.tenant_code")){
    const match=state.account?.email_normalized===values[0]&&
      (!values[1]||values[1]===UUID);
    return Promise.resolve(match?[{...state.account,registration_id:UUID,
      school_name:state.school.school_name,status:"pending",tenant_code:null,
      database_state:null}]:[]);
  }
  if(q.startsWith("update platform.registration_applicant_accounts")&&q.includes("set session_token_hash=null")){
    if(state.account?.session_token_hash===values[0])
      state.account.session_token_hash=null;
    state.mutations++;return Promise.resolve([]);
  }
  if(q.startsWith("update platform.registration_applicant_accounts")&&q.includes("set session_token_hash=")){
    state.account.session_token_hash=values[0];state.mutations++;return Promise.resolve([]);
  }
  if(q.startsWith("select a.registration_id,r.school_name,r.status,tc.tenant_code")){
    const valid=state.account?.session_token_hash===values[0]&&state.account?.verified_at;
    return Promise.resolve(valid?[{registration_id:UUID,school_name:state.school.school_name,
      status:"pending",tenant_code:null,database_state:null}]:[]);
  }
  throw Error("Unexpected synthetic query: "+q.slice(0,120));
 };
 sql.transaction=async commands=>{
  assert.equal(commands.length,2);
  assert.match(commands[0].q,/^insert into platform\.school_registrations/);
  assert.match(commands[1].q,/^insert into platform\.registration_applicant_accounts/);
  state.school={school_name:commands[0].values[1]};
  state.account={registration_id:UUID,email_normalized:commands[1].values[1],
    verification_token_hash:commands[1].values[2],
    verified_at:null,password_hash:null,password_salt:null,session_token_hash:null};
  state.mutations+=2;
 };
 const io={
  Request,Response,Headers,URL,AbortSignal,Date,Object,String,Number,Boolean,
  Array,JSON,encodeURIComponent,console:{warn:()=>{}},
  crypto:{randomUUID:()=>UUID},
  readJson:async req=>req.json(),
  verifyTurnstile:async (_env,_token,_req,action)=>{state.turnstile.push(action);},
  randomToken:()=>String(++generated===1?"a":"b").repeat(64),
  sha256Hex:async value=>sha(value),
  passwordHash:async password=>({hash:sha(password),salt:"synthetic-salt"}),
  verifyPassword:async(password,salt,hash)=>salt==="synthetic-salt"&&sha(password)===hash,
  cookieValue:(req,name)=>{
   const found=String(req.headers.get("cookie")||"").split(";").map(x=>x.trim())
     .find(x=>x.startsWith(name+"="));
   return found?decodeURIComponent(found.slice(name.length+1)):"";
  },
  json:(data,status=200,headers={})=>new Response(JSON.stringify(data),
    {status,headers:{"content-type":"application/json",...headers}}),
  error:(code,message,status)=>new Response(JSON.stringify({error:{code,message}}),
    {status,headers:{"content-type":"application/json"}}),
  fetch:async(url,options)=>{
   assert.equal(url,"https://api.resend.com/emails");
   assert.equal(options.method,"POST");
   const payload=JSON.parse(options.body);
   state.emails.push(payload);
   assert.deepEqual(payload.to,[EMAIL]);
   return {ok:true,status:200};
  }
 };
 const handler=vm.runInNewContext(code+"\nhandleApplicantOnboarding",io,
  {filename:"applicant-onboarding-synthetic-handler.js"});
 const request=(path,body,session)=>new Request("https://qa.example.test"+path,{
  method:body===undefined?"GET":"POST",
  headers:{"content-type":"application/json",...(session?{cookie:session}:{})},
  ...(body===undefined?{}:{body:JSON.stringify(body)})
 });
 return {state,env:{...env,...override},handler,request,sql,
  act:(path,body,session)=>handler(request(path,body,session),{...env,...override},sql,"synthetic-request")};
}
test("synthetic registration, single-use link, applicant-only login and logout stay isolated",async()=>{
 const h=harness();
 const initial=await h.act("/api/public/school-registration",{
  schoolName:"Synthetic QA School",contactName:"Test Owner",
  contactEmail:EMAIL,contactPhone:"000000000",country:"Ghana",
  institutionType:"basic_jhs",turnstileToken:"fake"
 });
 assert.equal(initial.status,201);
 assert.equal(h.state.emails.length,1);
 assert.equal(h.state.account.verified_at,null);
 const sent=h.state.emails[0].text;
 const token=new URL(sent.match(/https:\/\/qa\.example\.test\/applicant-setup\.html\?token=[a-f0-9]{64}/)[0])
   .searchParams.get("token");
 assert.equal(token.length,64);
 assert.doesNotMatch(await initial.text(),new RegExp(token));
 const inspect=await h.act("/api/public/applicant/inspect",{token});
 assert.equal(inspect.status,200);
 const complete=await h.act("/api/public/applicant/complete",{token,password:PASSWORD,turnstileToken:"fake"});
 assert.equal(complete.status,200);
 assert.equal((await complete.json()).applicantOnly,true);
 const replay=await h.act("/api/public/applicant/complete",{token,password:PASSWORD,turnstileToken:"fake"});
 assert.equal(replay.status,410);
 const login=await h.act("/api/public/applicant/login",{email:EMAIL,password:PASSWORD,turnstileToken:"fake"});
 assert.equal(login.status,200);
 assert.equal((await login.clone().json()).session.applicantOnly,true);
 assert.equal((await login.clone().json()).session.readyToSignIn,false);
 const cookie=login.headers.get("set-cookie").split(";")[0];
 assert.match(cookie,/^__Host-edusentia_applicant_session=/);
 const session=await h.act("/api/public/applicant/session",undefined,cookie);
 assert.equal(session.status,200);
 assert.equal((await session.json()).session.readyToSignIn,false);
 const logout=await h.act("/api/public/applicant/logout",{},cookie);
 assert.equal(logout.status,200);
 const denied=await h.act("/api/public/applicant/session",undefined,cookie);
 assert.equal(denied.status,401);
 assert.deepEqual(h.state.turnstile,[
  "school_registration","applicant_setup","applicant_setup","applicant_login"
 ]);
 assert.equal(h.state.emails.length,1);
});
test("untrusted verification destination fails before creating a school or sending mail",async()=>{
 const h=harness({APPLICANT_SETUP_URL:"https://attacker.example.test/applicant-setup.html"});
 await assert.rejects(h.act("/api/public/school-registration",{
  schoolName:"Synthetic QA School",contactName:"Test Owner",
  contactEmail:EMAIL,institutionType:"basic_jhs",turnstileToken:"fake"
 }),/Applicant verification is unavailable/);
 assert.equal(h.state.school,null);
 assert.equal(h.state.account,null);
 assert.equal(h.state.emails.length,0);
});
test("disabled verified applicant workflow falls back to legacy registration without creating applicant credentials",async()=>{
 const h=harness({SCHOOL_APPLICANT_LOGIN_ENABLED:"false"});
 const response=await h.act("/api/public/school-registration",{schoolName:"Synthetic QA School"});
 // Existing legacy school-registration route is handled separately by
 // platform-routes.ts; do not silently change pre-existing manual intake.
 assert.equal(response,null);
 assert.equal(h.state.mutations,0);
 assert.equal(h.state.emails.length,0);
});
