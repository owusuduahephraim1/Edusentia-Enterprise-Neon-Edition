import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {ORIGIN,WORKER_URL,readQaSql,verifyStagingPages} from "./applicant-staging-real-email.mjs";
import {assertHotfixScope,verify} from "./applicant-staging-login-hotfix.mjs";

export const schools=[
  ["basic_jhs","info+qa-basic@edusentia.com","Synthetic Cedar Basic JHS"],
  ["senior_high","info+qa-shs@edusentia.com","Synthetic Ridge SHS"]
];
// Apply only to the ephemeral staging checkout. No production bundle changes.
export function stagingSource(source){
  const replaceOnce=(a,b)=>{
    if(source.split(a).length!==2)throw Error("QA_SOURCE_DRIFT");
    source=source.replace(a,b);
  };
  replaceOnce('email==="info@edusentia.com";',
    '["info@edusentia.com",...'+JSON.stringify(schools.map(x=>x[1]))+'].includes(email);');
  replaceOnce('to:[email],','to:[env.TURNSTILE_TEST_MODE==="true" && env.APP_ORIGIN===QA_ORIGIN && qaRecipientAuthorized(env,email) ? "info@edusentia.com" : email],');
  return source;
}
export async function submit(key,fetcher=fetch){
  if(!/^[a-f0-9]{64}$/.test(key))throw Error("QA_KEY_REQUIRED");
  for(const [institutionType,contactEmail,schoolName] of schools){
    const response=await fetcher(WORKER_URL+"/api/public/school-registration",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
      headers:{origin:ORIGIN,"content-type":"application/json","x-edusentia-qa-authorization":key},
      body:JSON.stringify({institutionType,contactEmail,schoolName,contactName:"Synthetic Administrator",
        country:"Ghana",contactPhone:"",turnstileToken:"XXXX.DUMMY.TOKEN.XXXX"})
    });
    const body=await response.json().catch(()=>null);
    if(response.status!==201||body?.registration?.status!=="pending"||
       body.registration.institution_type!==institutionType||body.emailVerificationRequired!==true)
      throw Error("QA_INTAKE_FAILED_"+institutionType+"_"+response.status);
    console.log("Pending registration accepted: "+institutionType);
  }
}
async function main(env){
  assertHotfixScope(env);
  if(env.PAIRED_ACTION!=="REGISTER_TWO_SYNTHETIC_SCHOOLS")throw Error("QA_SCOPE");
  if(process.argv[2]==="build"){
    const path="worker/src/applicant-onboarding.ts";
    fs.writeFileSync(path,stagingSource(fs.readFileSync(path,"utf8")));
    return;
  }
  if(process.argv[2]!=="register")throw Error("QA_MODE");
  await verify(env);
  await verifyStagingPages();
  const key=JSON.parse(fs.readFileSync(env.RUNNER_TEMP+"/applicant-login-hotfix-secrets.json","utf8")).APPLICANT_QA_REGISTRATION_SECRET;
  await submit(key);
  const check=schools.map(([type,email,name])=>"(r.institution_type='"+type+"' and a.email_normalized='"+email+"' and r.school_name='"+name+"')").join(" or ");
  const count=readQaSql("select count(distinct r.institution_type) from platform.school_registrations r join platform.registration_applicant_accounts a on r.id=a.registration_id where r.status='pending' and r.tenant_id is null and a.verified_at is null and a.verification_token_hash is not null and ("+check+")",env);
  if(count!=="2")throw Error("QA_PAIR_NOT_CONFIRMED");
}
if(process.argv[1]===fileURLToPath(import.meta.url))main(process.env).catch(e=>{
  console.error(/^QA_[A-Z0-9_a-z]+$/.test(e.message)?e.message:"QA_PAIR_FAILED");
  process.exitCode=1;
});
