import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {scopedApplicant,verifyCandidate} from '../scripts/controlled-applicant-pilot.mjs';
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
