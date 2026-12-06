import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

// Synthetic only. Executes the actual applicant handler with a mocked SQL
// adapter, Turnstile and Resend. No network, production Neon, or real email.
const src=fs.readFileSync("worker/src/applicant-onboarding.ts","utf8");
const js=stripTypeScriptTypes(src,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const hour=60*60*1000,minute=60*1000;
const ID="11111111-2222-4333-8444-555555555555";

function makeHarness({attempts=5,lastAttemptMs=Date.now()-25*hour,
  matching=true,providerOk=true,raceLost=false}={}){
  const state={attempts,lastAttemptMs,emails:0,queryTexts:[],email:"qa-user@example.test"};
  const now=Date.now();
  function allowed(){
    return matching&&(state.attempts<5||state.lastAttemptMs<now-24*hour)&&
      (state.lastAttemptMs===null||state.lastAttemptMs<now-90*1000);
  }
  async function sql(strings,...bindings){
    const statement=strings.join("$").replace(/\s+/g," ").trim();
    state.queryTexts.push(statement);
    if(statement.startsWith("select a.registration_id,r.school_name")){
      return allowed()&&bindings[0]===state.email?
        [{registration_id:ID,school_name:"Synthetic Academy"}]:[];
    }
    if(statement.startsWith("update platform.registration_applicant_accounts")){
      if(!allowed()||raceLost)return [];
      state.attempts=state.lastAttemptMs===null||state.lastAttemptMs<now-24*hour?
        1:state.attempts+1;
      state.lastAttemptMs=now;
      return [{registration_id:ID}];
    }
    throw Error("Unexpected SQL operation in mock: "+statement.slice(0,100));
  }
  const env={...cfg.env.staging.vars,SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
    SCHOOL_ACCESS_GATE_ENABLED:"true",RESEND_API_KEY:"synthetic-secret",
    EMAIL_FROM:"Edusentia QA <test@notify.edusentia.com>",
    SESSION_PEPPER:"synthetic-pepper"};
  const context={
    URL,Request,Response,Headers,AbortSignal,Date,JSON,Array,Number,String,
    Boolean,Object,Error,encodeURIComponent,
    readJson:async req=>req.json(),
    verifyTurnstile:async()=>{},
    sha256Hex:async()=> "synthetic-hash",
    randomToken:()=> "a1".repeat(32),
    passwordHash:async()=>{throw Error("Unexpected password operation");},
    verifyPassword:async()=>{throw Error("Unexpected password operation");},
    cookieValue:()=>"",
    error:(code,message,status)=>new Response(JSON.stringify({error:{code,message}}),{status}),
    json:(data,status=200)=>new Response(JSON.stringify(data),{status}),
    fetch:async()=>{
      state.emails++;
      return {ok:providerOk,status:providerOk?200:503};
    },
    console:{warn(){}}
  };
  const handler=vm.runInNewContext(js+"\nhandleApplicantOnboarding",context,
    {filename:"applicant-onboarding-recovery.cjs"});
  async function resend(email=state.email){
    const req=new Request("https://worker.example.test/api/public/applicant/resend",{
      method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({email,turnstileToken:"synthetic-turnstile"})});
    const r=await handler(req,env,sql,"qa-request");
    return {status:r.status,body:await r.json()};
  }
  return {resend,state};
}

test("a five-attempt unverified applicant is recoverable after 24h",async()=>{
  const h=makeHarness();
  const r=await h.resend();
  assert.equal(r.status,202);
  assert.equal(r.body.accepted,true);
  assert.equal(h.state.emails,1);
  assert.equal(h.state.attempts,1);
  assert.ok(h.state.queryTexts.some(s=>s.includes("case when verification_sent_at is null")||
     s.includes("verification_send_count=case")));
});

test("within 24h a five-attempt applicant still cannot request further messages",async()=>{
  const h=makeHarness({attempts:5,lastAttemptMs:Date.now()-2*minute});
  const r=await h.resend();
  assert.equal(r.status,202);
  assert.equal(h.state.emails,0);
  assert.equal(h.state.attempts,5);
});

test("a permitted resend respects the 90-second cooldown",async()=>{
  const h=makeHarness({attempts:2,lastAttemptMs:Date.now()-30*1000});
  const r=await h.resend();
  assert.equal(r.status,202);
  assert.equal(h.state.emails,0);
  assert.equal(h.state.attempts,2);
});

test("a provider error remains generic, throttled and counted",async()=>{
  const h=makeHarness({attempts:3,lastAttemptMs:Date.now()-2*minute,providerOk:false});
  const r=await h.resend();
  assert.equal(r.status,202);
  assert.equal(r.body.accepted,true);
  assert.equal(h.state.emails,1);
  assert.equal(h.state.attempts,4,"Ambiguous delivery must still consume an attempt");
});

test("no matching applicant and a lost update race must not send",async()=>{
  for(const opts of [{matching:false},{raceLost:true}]){
    const h=makeHarness(opts);
    const r=await h.resend();
    assert.equal(r.status,202);
    assert.equal(h.state.emails,0);
  }
});

test("both SQL read and conditional update enforce the 24h rollover",()=>{
  const from=src.indexOf('if(method==="POST"&&path==="/api/public/applicant/resend")');
  const to=src.indexOf('if(method==="POST"&&path==="/api/public/applicant/inspect")');
  const route=src.slice(from,to);
  assert.ok(from>0&&to>from);
  assert.ok((route.match(/verification_sent_at<now\(\)-interval '24 hours'/g)||[]).length>=3);
  assert.ok((route.match(/verification_send_count<5/g)||[]).length>=2);
  assert.ok((route.match(/verification_sent_at<now\(\)-interval '90 seconds'/g)||[]).length>=2);
  assert.match(route,/verified_at is null and password_hash is null/);
  assert.match(route,/return json\(ACCEPTED,202\)/);
  assert.doesNotMatch(route,/return json\([^\n]*token/);
});

test("production commercial switches are untouched",()=>{
  assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
  assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
  assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
  assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
  assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
});
