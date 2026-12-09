import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

// Pure fixture tests: no Resend keys, real email, Cloudflare, Neon or prod changes.
const source=readFileSync("worker/src/applicant-onboarding.ts","utf8");
const javascript=stripTypeScriptTypes(source,{mode:"transform"})
 .replace(/^import .*?;$/gm,"").replace(/^export /gm,"");
const id="11111111-1111-4111-8111-111111111111";
const env={
 SCHOOL_APPLICANT_LOGIN_ENABLED:"true",
 SCHOOL_ACCESS_GATE_ENABLED:"true",
 RESEND_API_KEY:"synthetic-not-real",
 EMAIL_FROM:"Edusentia QA <qa@verified.example.test>",
 APPLICANT_SETUP_URL:"https://edusentia-library-staging.pages.dev/applicant-setup.html",
 APP_ORIGIN:"https://edusentia-library-staging.pages.dev",
 SESSION_PEPPER:"synthetic-not-real"
};
function mock({updateReturnsRow=true,providerSucceeds=false}={}){
 const statements=[],http=[],warnings=[];
 const sql=(strings,...values)=>{
   const query=strings.reduce((acc,str,i)=>acc+str+(i<values.length?"?":""),"");
   statements.push(query);
   if(query.includes("select a.registration_id,r.school_name"))
     return Promise.resolve([{registration_id:id,school_name:"Synthetic School"}]);
   if(query.includes("update platform.registration_applicant_accounts"))
     return Promise.resolve(updateReturnsRow?[{registration_id:id}]:[]);
   throw Error("Unexpected fixture query");
 };
 const ctx={
  URL,Request,Response,AbortSignal,String,Boolean,Number,Date,Error,Object,JSON,
  encodeURIComponent,crypto:{randomUUID:()=>id},
  readJson:async()=>({email:"school-owner@example.test",turnstileToken:"synthetic"}),
  verifyTurnstile:async()=>true,
  randomToken:()=> "a".repeat(64),
  sha256Hex:async()=> "b".repeat(64),
  passwordHash:async()=>({hash:"synthetic",salt:"synthetic"}),
  verifyPassword:async()=>false,
  json:(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json"}}),
  error:(code,message,status)=>new Response(JSON.stringify({code,message}),{status}),
  console:{warn:(x)=>warnings.push(x)},
  fetch:async(url,opts)=>{
    http.push({url,opts});
    if(!providerSucceeds)return {ok:false,status:503};
    return {ok:true,status:200};
  }
 };
 const {handleApplicantOnboarding}=vm.runInNewContext(
  javascript+"\n({handleApplicantOnboarding})",ctx,
  {filename:"applicant-onboarding-fixture.js"});
 return {
  execute:()=>handleApplicantOnboarding(
   new Request("https://api.synthetic.test/api/public/applicant/resend",{method:"POST"}),
   env,sql,"synthetic-id"),
  statements,http,warnings
 };
}
test("resend SQL keeps 90-second cooldown and resets five-attempt lock only after one hour",async()=>{
 const fixture=mock({providerSucceeds:true});
 const response=await fixture.execute();
 assert.equal(response.status,202);
 assert.equal(fixture.statements.length,2);
 const [read,write]=fixture.statements;
 assert.match(read,/a\.verification_send_count<5[\s\S]*or a\.verification_sent_at<now\(\)-interval '1 hour'/);
 assert.match(read,/a\.verification_sent_at is null or a\.verification_sent_at<now\(\)-interval '90 seconds'/);
 assert.match(write,/verification_send_count=case[\s\S]*when verification_sent_at is null or verification_sent_at<now\(\)-interval '1 hour'[\s\S]*then 1 else verification_send_count\+1 end/);
 assert.match(write,/verification_send_count<5[\s\S]*or verification_sent_at<now\(\)-interval '1 hour'/);
 assert.match(write,/verification_sent_at is null or verification_sent_at<now\(\)-interval '90 seconds'/);
 assert.match(write,/exists\(select 1 from platform\.school_registrations r[\s\S]*r\.status='pending'/);
 assert.equal(fixture.http.length,1);
 assert.equal(fixture.http[0].url,"https://api.resend.com/emails");
});
test("a provider outage returns generic accepted response, without leaking tokens or blocking future retries forever",async()=>{
 const fixture=mock();
 const response=await fixture.execute();
 assert.equal(response.status,202);
 const json=await response.json();
 assert.equal(json.accepted,true);
 assert.doesNotMatch(JSON.stringify(json),/school-owner|Synthetic School|a{64}|b{64}/);
 assert.equal(fixture.warnings.length,1);
 assert.match(fixture.warnings[0],/applicant\.verification_send_failed/);
 assert.doesNotMatch(fixture.warnings[0],/school-owner|a{64}|b{64}/);
});
test("concurrent request that fails atomic update never sends an unauthorized email",async()=>{
 const fixture=mock({updateReturnsRow:false});
 const response=await fixture.execute();
 assert.equal(response.status,202);
 assert.equal(fixture.http.length,0);
});
test("production registration remains off and commercial gates unchanged",()=>{
 const cfg=JSON.parse(readFileSync("worker/wrangler.jsonc","utf8"));
 assert.notEqual(cfg.vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
 assert.equal(cfg.vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
 assert.equal(cfg.vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(cfg.vars.PAYSTACK_MODE,"disabled");
 assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
});
