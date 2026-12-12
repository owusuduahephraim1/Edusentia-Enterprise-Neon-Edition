import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {scopedApplicant,verifyCandidate,verifyControlledPilotPublicApi} from '../scripts/controlled-applicant-pilot.mjs';
const id="11111111-1111-4111-8111-111111111111";
const src=readFileSync("worker/src/applicant-onboarding.ts","utf8");
test("controlled pilot requires a canonical target, Turnstile and atomic single claim",()=>{
 const built=scopedApplicant(src,id);
 assert.throws(()=>scopedApplicant(src,""));
 assert.throws(()=>scopedApplicant(built,id));
 assert.ok(built.includes("where r.id='"+id+"'::uuid and r.tenant_id is null"));
 assert.ok(built.includes("on conflict (registration_id) do nothing returning registration_id"));
 assert.ok(built.includes('if(path==="/api/public/school-registration")return null;'));
 assert.equal(built.includes("verification_send_count=case"),false);
});
test("only the approved legacy row can send once",async()=>{
 const built=scopedApplicant(src,id);
 const source=built.slice(built.indexOf("  if(method===\"POST\"&&path===\"/api/public/applicant/resend\")"),built.indexOf('  if(method==="POST"&&path==="/api/public/applicant/inspect")'));
 const code=stripTypeScriptTypes('async function submit(request){'+source+'}');
 let count=0,claimed=false;
 const sql=async parts=>{
   if(parts[0].trim().startsWith('select r.id'))return [{registration_id:id,school_name:'QA'}];
   if(claimed)return [];
   claimed=true;return [{registration_id:id}];
 };
 const submit=new Function('sql','sendVerification',`const method="POST",path="/api/public/applicant/resend",env={RESEND_API_KEY:true,EMAIL_FROM:true},
 qaMutationAuthorized=()=>true,readJson=x=>x,verifyTurnstile=(_,token)=>{if(!token)throw Error('challenge')},
 normalizedEmail=x=>x,validEmail=()=>true,qaRecipientAuthorized=()=>true,linkFor=()=>{},randomToken=()=>1,
 verificationHash=()=>2,json=()=>202,ACCEPTED={};`+code+';return submit;')(sql,()=>count++);
 const req={email:"synthetic@example.test",turnstileToken:true};
 await assert.rejects(submit({...req,turnstileToken:false}),/challenge/);
 await submit({...req,registrationId:"other"});assert.equal(count,0);
 await Promise.all([submit(req),submit(req)]);assert.equal(count,1);
});
test("commercial or unguarded configurations fail closed",()=>{
 assert.throws(()=>verifyCandidate([],[]));
 const flags=["SCHOOL_ACCESS_GATE_ENABLED","SCHOOL_APPLICANT_LOGIN_ENABLED"].map(name=>({name,type:"plain_text",text:"true"}));
 assert.throws(()=>verifyCandidate(flags,[]));
});

test("controlled pilot retries transient edge health failures without weakening anonymous gate",async()=>{
  let calls=0,sleeps=0;
  const request=async url=>{
    calls++;
    if(url.endsWith("/health")){
      if(calls===1)return new Response(JSON.stringify({ok:false,database:false,storage:true}),{status:503});
      return new Response(JSON.stringify({ok:true,database:true,storage:true}),{status:200});
    }
    if(url.endsWith("/public/applicant/session"))return new Response(null,{status:401});
    throw Error("unexpected endpoint");
  };
  const result=await verifyControlledPilotPublicApi(request,{
    attempts:3,sleep:async delay=>{assert.equal(delay,2500);sleeps++;}
  });
  assert.equal(result.ok,true);
  assert.equal(result.anonymousDenied,true);
  assert.equal(sleeps,1);
  assert.equal(calls,3);
});
test("controlled pilot refuses anonymous session 200 immediately, including during propagation",async()=>{
  let calls=0;
  await assert.rejects(verifyControlledPilotPublicApi(async url=>{
    calls++;
    return new Response(JSON.stringify({ok:true,database:true,storage:true}),{status:200});
  },{attempts:3,sleep:async()=>{throw Error("must never retry an unsafe session");}}),
  /PILOT_ANONYMOUS_ACCESS_UNSAFE/);
  assert.equal(calls,2);
});
test("persistently unhealthy Worker is rejected with safe diagnostic after bounded retries",async()=>{
  let attempts=0;
  await assert.rejects(verifyControlledPilotPublicApi(async url=>{
    attempts++;
    return new Response(JSON.stringify({ok:false,database:false,storage:true}),{status:503});
  },{attempts:2,sleep:async()=>{}}),/PILOT_HEALTH_HTTP_503/);
  assert.equal(attempts,2);
});
test("pilot preserves rollback baseline verification and refuses checkout activation",()=>{
  const s=readFileSync("scripts/controlled-applicant-pilot.mjs","utf8");
  assert.match(s,/await attest\(original,inspectReleaseBaseline\);/);
  assert.match(s,/PILOT_ROLLBACK_VERIFIED_PINNED_BASELINE/);
  assert.match(s,/PILOT_ROLLBACK_UNVERIFIED/);
  assert.match(s,/await verifyControlledPilotPublicApi\(\)/);
  assert.match(s,/BILLING_CHECKOUT_ENABLED==="false"/);
  assert.match(s,/PAYSTACK_MODE==="disabled"/);
  assert.doesNotMatch(s,/PAYSTACK_MODE:"live"|PAYSTACK_LIVE_APPROVED:"true"/);
});
