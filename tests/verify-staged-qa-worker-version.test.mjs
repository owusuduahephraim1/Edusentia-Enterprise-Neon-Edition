import test from "node:test";
import assert from "node:assert/strict";
import {
  bindingFingerprint,assertVersionParity,parseCandidateId,
  baseline,verifyCandidate,verifyDeployment,StagedVersionRefusal
} from "../scripts/verify-staged-qa-worker-version.mjs";
const CURRENT="11111111-1111-4111-8111-111111111111";
const CANDIDATE="22222222-2222-4222-8222-222222222222";
const WORKER="edusentia-enterprise-neon-api-staging";
const approved={
  APP_ORIGIN:"https://edusentia-library-staging.pages.dev",
  APPLICANT_SETUP_URL:"https://edusentia-library-staging.pages.dev/applicant-setup.html",
  SCHOOL_ACCESS_GATE_ENABLED:"true",
  BILLING_CHECKOUT_ENABLED:"false",
  PAYSTACK_MODE:"disabled",
  PAYSTACK_LIVE_APPROVED:"false",
  TURNSTILE_TEST_MODE:"true",
  SCHOOL_APPLICANT_LOGIN_ENABLED:"false"
};
const b=(name,type,value)=>({name,type,...(type==="plain_text"?{text:value}:type==="r2_bucket"?{bucket_name:value}:{})});
function bindings(){
  return [
    b("DATABASE_URL","secret_text"),b("RESEND_API_KEY","secret_text"),
    b("TURNSTILE_SECRET","secret_text"),
    b("PROVISIONER_DATABASE_URL","secret_text"),
    b("SESSION_PEPPER","secret_text"),
    b("PAYSTACK_SECRET_KEY","secret_text"),
    b("EMAIL_FROM","plain_text","Edusentia <no-reply@notify.edusentia.com>"),
    b("OBJECTS","r2_bucket","edusentia-teacher-library-staging"),
    ...Object.entries(approved).map(([name,value])=>b(name,"plain_text",value))
  ];
}
const version=(id,bb=bindings())=>({id,resources:{bindings:bb}});
const deployment=(id=CURRENT)=>({
 success:true,result:{deployments:[{id:"deploy-id-1",versions:[{version_id:id,percentage:100}]}]}
});
const env={
 GITHUB_REPOSITORY:"owusuduahephraim1/Edusentia-Enterprise-Neon-Edition",
 GITHUB_ACTOR:"owusuduahephraim1",
 GITHUB_EVENT_NAME:"workflow_dispatch",
 GITHUB_REF:"refs/heads/main",
 EDUSENTIA_QA_DB_ACTION:"ATTEST_AND_REBIND_STAGING_ONLY",
 CLOUDFLARE_ACCOUNT_ID:"f".repeat(32),CLOUDFLARE_API_TOKEN:"t".repeat(30)
};
const provider=(current=version(CURRENT),candidate=version(CANDIDATE),dep=deployment())=>
  async(url,options)=>{
    assert.equal(options.method,"GET");
    assert.match(url,new RegExp("/workers/scripts/"+WORKER));
    let result;
    if(url.endsWith("/deployments"))return {ok:true,json:async()=>dep};
    if(url.endsWith("/versions/"+CURRENT))result=current;
    if(url.endsWith("/versions/"+CANDIDATE))result=candidate;
    if(!result)throw Error("unexpected path");
    return {ok:true,json:async()=>({success:true,result})};
  };
test("baseline snapshots exact serving Worker, keeps all other binding identities",async()=>{
 const result=await baseline({env,fetcher:provider()});
 assert.equal(result.sourceVersion,CURRENT);
 assert.equal(result.bindingFingerprint.length,bindings().length-1);
 assert.equal(result.bindingFingerprint.find(x=>x.name==="OBJECTS").type,"r2_bucket");
 assert.ok(!JSON.stringify(result).includes("no-reply@notify.edusentia.com"));
});
test("candidate accepted only when previous binding identities and gated flags preserved",async()=>{
 const before=await baseline({env,fetcher:provider()});
 const result=await verifyCandidate({before,candidateId:CANDIDATE,env,fetcher:provider()});
 assert.equal(result.eligibleForExplicitStagingOnlyDeployment,true);
});
test("metadata comparison blocks silent deletion or modification of other bindings",async()=>{
 const before=await baseline({env,fetcher:provider()});
 for(const mutate of [
   bb=>bb.filter(x=>x.name!=="EMAIL_FROM"),
   bb=>bb.map(x=>x.name==="EMAIL_FROM"?{...x,text:"other@invalid.com"}:x),
   bb=>bb.map(x=>x.name==="OBJECTS"?{...x,bucket_name:"edusentia-enterprise-neon"}:x),
   bb=>bb.map(x=>x.name==="PAYSTACK_SECRET_KEY"?{...x,type:"plain_text",text:"false"}:x),
   bb=>bb.map(x=>x.name==="BILLING_CHECKOUT_ENABLED"?{...x,text:"true"}:x)
 ]){
   await assert.rejects(
     ()=>verifyCandidate({before,candidateId:CANDIDATE,env,
       fetcher:provider(version(CURRENT),version(CANDIDATE,mutate(bindings())))}),
     /STAGING_|STAGE_/);
 }
});
test("candidate fails if serving deployment changed during staging",async()=>{
 const before=await baseline({env,fetcher:provider()});
 await assert.rejects(
   ()=>verifyCandidate({before,candidateId:CANDIDATE,env,
     fetcher:provider(version(CURRENT),version(CANDIDATE),deployment(CANDIDATE))}),
   StagedVersionRefusal);
});
test("candidate ID parsing refuses ambiguity, unchanged version or missing id",()=>{
 assert.equal(parseCandidateId("Created Version ID: "+CANDIDATE,CURRENT),CANDIDATE);
 for(const output of ["",CURRENT,CANDIDATE+" "+CURRENT,"secret successfully uploaded"])
   assert.throws(()=>parseCandidateId(output,CURRENT),StagedVersionRefusal);
});
test("post deployment requires exact verified candidate at 100 percent traffic",async()=>{
 const original=await baseline({env,fetcher:provider()});
 const after={success:true,result:{deployments:[{
   id:"deploy-id-2",versions:[{version_id:CANDIDATE,percentage:100}]
 }]}};
 const accepted=await verifyDeployment({
   before:original,candidateId:CANDIDATE,env,
   fetcher:provider(version(CURRENT),version(CANDIDATE),after)
 });
 assert.equal(accepted.publishedToStagingOnly,true);
 assert.equal(accepted.preexistingBindingsPreserved,true);
 await assert.rejects(()=>verifyDeployment({
   before:original,candidateId:CANDIDATE,env,fetcher:provider()
 }),StagedVersionRefusal);
});
test("source scope and binding drift fail closed",async()=>{
 await assert.rejects(()=>baseline({env:{...env,GITHUB_REF:"refs/heads/main-evil"},fetcher:provider()}),StagedVersionRefusal);
 assert.throws(()=>assertVersionParity(bindingFingerprint(bindings()),[]),StagedVersionRefusal);
 await assert.rejects(()=>baseline({env,fetcher:provider(version(CURRENT,bindings().filter(x=>x.name!=="EMAIL_FROM")))}));
});
