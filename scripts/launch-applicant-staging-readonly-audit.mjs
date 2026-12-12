/**
 * Protected, READ-ONLY Cloudflare staging Worker readiness audit.
 * Does not send email, inspect secret values, deploy, create applicants, or
 * enable flags. It cannot prove a write-only DATABASE_URL points to QA Neon.
 */
import {pathToFileURL} from "node:url";
import {currentDeploymentSnapshot,normalizeBindings} from "./audit-resend-undeployed-worker-version.mjs";
const REPO="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition";
const WORKER="edusentia-enterprise-neon-api-staging";
const STAGING_APP="https://edusentia-library-staging.pages.dev";
export class StagingRefusal extends Error {
  constructor(code){super(code);this.code=code;this.name="StagingRefusal";}
}
const refuse=code=>{throw new StagingRefusal(code);};
export function assertStagingAuditScope(env={}){
  if(env.GITHUB_REPOSITORY!==REPO||
    env.GITHUB_REF!=="refs/heads/main"||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
    env.EDUSENTIA_LAUNCH_QA_ACTION!=="AUDIT_BOTH_READ_ONLY"||
    !/^[0-9a-f]{32}$/i.test(String(env.CLOUDFLARE_ACCOUNT_ID||""))||
    String(env.CLOUDFLARE_API_TOKEN||"").length<20)
    refuse("STAGING_AUDIT_SCOPE_DENIED");
}
export function inspectStagingVersion(version,id){
  if(version?.id!==id)refuse("STAGING_VERSION_ID_MISMATCH");
  let bindings;
  try{bindings=normalizeBindings(version?.resources?.bindings);}
  catch{refuse("STAGING_BINDINGS_UNREADABLE");}
  const m=new Map(bindings.map(x=>[x.name,x]));
  if(m.size!==bindings.length)refuse("STAGING_BINDINGS_DUPLICATED");
  for(const name of ["DATABASE_URL","RESEND_API_KEY","TURNSTILE_SECRET"]){
    if(m.get(name)?.type!=="secret_text")refuse("STAGING_PROTECTED_BINDING_MISSING_"+name);
  }
  // Staging EMAIL_FROM has historically been stored as a plain-text identity.
  // Secret types are accepted too, but values must never be printed.
  const sender=m.get("EMAIL_FROM");
  if(!sender||!["secret_text","plain_text"].includes(sender.type))
    refuse("STAGING_SENDER_BINDING_MISSING");
  if(sender.type==="plain_text" && sender.text!=="Edusentia <no-reply@notify.edusentia.com>")
    refuse("STAGING_SENDER_NOT_APPROVED");
  if(m.has("PROVISIONER_DATABASE_URL")&&m.get("PROVISIONER_DATABASE_URL").type!=="secret_text")
    refuse("STAGING_PROVISIONER_BINDING_NOT_SECRET");
  const expected={
    APP_ORIGIN:STAGING_APP,
    APPLICANT_SETUP_URL:STAGING_APP+"/applicant-setup.html",
    SCHOOL_ACCESS_GATE_ENABLED:"true",
    BILLING_CHECKOUT_ENABLED:"false",
    PAYSTACK_MODE:"disabled",
    PAYSTACK_LIVE_APPROVED:"false"
  };
  for(const [name,value] of Object.entries(expected)){
    const b=m.get(name);
    if(b?.type!=="plain_text"||b.text!==value)
      refuse("STAGING_SAFE_FLAG_MISMATCH_"+name);
  }
  if(m.has("SCHOOL_APPLICANT_LOGIN_ENABLED") &&
     (m.get("SCHOOL_APPLICANT_LOGIN_ENABLED").type!=="plain_text" ||
      m.get("SCHOOL_APPLICANT_LOGIN_ENABLED").text!=="false"))
    refuse("STAGING_APPLICANT_ACTIVATION_NOT_AUTHORIZED");
  return Object.freeze({
    senderPresent:true,turnstileSecretPresent:true,qaWorkerDbSecretPresent:true,
    applicantActivationEnabled:false,commercialCollectionEnabled:false,
    stagingUrlMatches:true
  });
}
export async function auditStagingReadOnly({env=process.env,fetcher=fetch,allowProtectedLogin=false}={}){
  assertStagingAuditScope(env);
  const root="https://api.cloudflare.com/client/v4/accounts/"+
    env.CLOUDFLARE_ACCOUNT_ID+"/workers/scripts/"+WORKER;
  const get=async(path)=>{
    let res;
    try{res=await fetcher(root+path,{
      method:"GET",redirect:"error",
      signal:AbortSignal.timeout(20000),
      headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN}
    });}catch{refuse("STAGING_PROVIDER_UNREACHABLE");}
    if(!res.ok)refuse("STAGING_CLOUDFLARE_HTTP_"+res.status);
    let data;
    try{data=await res.json();}catch{refuse("STAGING_API_RESPONSE_UNREADABLE");}
    if(data?.success!==true)refuse("STAGING_PROVIDER_RESPONSE_UNSUCCESSFUL");
    return data;
  };
  let before;
  try{before=currentDeploymentSnapshot(await get("/deployments"));}
  catch(e){if(e instanceof StagingRefusal)throw e;refuse("STAGING_DEPLOYMENT_UNVERIFIABLE");}
  if(before.versions.length<1)refuse("STAGING_NO_SERVING_VERSIONS");
  let protectedLogin=false;
  for(const {version_id} of before.versions){
    const version=await get("/versions/"+encodeURIComponent(version_id));
    try{
      inspectStagingVersion(version.result,version_id);
    }catch(error){
      // Keep pre-activation callers strict. Only the combined metadata audit
      // may attest a single fully serving, owner-inbox-only QA login.
      if(!allowProtectedLogin || error.code!=="STAGING_APPLICANT_ACTIVATION_NOT_AUTHORIZED" ||
         before.versions.length!==1 || before.versions[0].percentage!==100)throw error;
      const {normalizeQaVersionBindings,verifyBindings}=await import("./applicant-staging-real-email.mjs");
      verifyBindings(normalizeQaVersionBindings(version.result.resources.bindings));
      protectedLogin=true;
    }
  }
  let after;
  try{after=currentDeploymentSnapshot(await get("/deployments"));}
  catch(e){if(e instanceof StagingRefusal)throw e;refuse("STAGING_DEPLOYMENT_UNVERIFIABLE");}
  if(JSON.stringify(before)!==JSON.stringify(after))
    refuse("STAGING_DEPLOYMENT_CHANGED_DURING_AUDIT");
  return Object.freeze({
    outcome:"STAGING_BINDING_AUDIT_PASSED",
    worker:WORKER,
    versionsInspected:before.versions.length,
    senderBindingPresent:true,
    turnstileSecretPresent:true,
    productionPaymentDisabled:true,
    applicantActivationDisabled:!protectedLogin,
    databaseSecretTargetIndependentlyAttested:false,
    realEmailDeliveryVerified:false,
    applicantRedemptionVerified:false,
    madeProviderWrites:false,
    commercialReleaseApproved:false
  });
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 auditStagingReadOnly({allowProtectedLogin:true}).then(x=>process.stdout.write(JSON.stringify(x)+"\n"))
 .catch(e=>{
   process.stderr.write((e instanceof StagingRefusal?e.code:"STAGING_AUDIT_FAILED")+"\n");
   process.exitCode=1;
 });
}
