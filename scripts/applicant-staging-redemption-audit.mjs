// Owner-only read-only synthetic Neon proof of the completed applicant email/login journey.
// Does not require an email token or password and will never emit contact details.
import {fileURLToPath} from "node:url";
import {assertOwnerScope,assertQaConnections,QA_BRANCH} from "./applicant-staging-owner-readiness.mjs";
import {readQaSql} from "./applicant-staging-real-email.mjs";

const ACTION="CHECK_QA_REDEMPTION_READ_ONLY";
function refuse(){throw Error("APPLICANT_QA_REDEMPTION_AUDIT_REFUSED");}
export function assertScope(env){
  assertOwnerScope({...env,APPLICANT_QA_ACTION:"READ_ONLY_APPLICANT_STAGING"});
  if(env.GITHUB_REF_NAME!=="main"||env.GITHUB_HEAD_REF||
     env.APPLICANT_REDEMPTION_ACTION!==ACTION)refuse();
  assertQaConnections(env);
  return true;
}
export const QUERY=[
  "select case when current_database()!='edusentia'",
  "or current_user!='edusentia_qa_auditor'",
  "or current_setting('neon.branch_id',true)!='"+QA_BRANCH+"' then 'INVALID_SCOPE'",
  "when (select count(*) from platform.school_registrations",
  "where school_name='QA Applicant Verified Email Pilot' and lower(contact_email)='info@edusentia.com'",
  "and status='pending')!=1 then 'NOT_FOUND'",
  "when (select count(*) from platform.tenant_control t",
  "join platform.school_registrations r on r.id=t.registration_id",
  "where r.school_name='QA Applicant Verified Email Pilot')!=0 then 'UNEXPECTED_TENANT'",
  "when (select count(*) from platform.registration_applicant_accounts a",
  "join platform.school_registrations r on r.id=a.registration_id",
  "where r.school_name='QA Applicant Verified Email Pilot' and a.verified_at is not null",
  "and a.password_hash is not null and a.password_salt is not null",
  "and a.verification_token_hash is null and a.verification_expires_at is null",
  "and a.session_token_hash is not null and a.session_expires_at>now())=1 then 'VERIFIED_SIGNED_IN'",
  "when (select count(*) from platform.registration_applicant_accounts a",
  "join platform.school_registrations r on r.id=a.registration_id",
  "where r.school_name='QA Applicant Verified Email Pilot' and a.verified_at is not null",
  "and a.password_hash is not null and a.password_salt is not null",
  "and a.verification_token_hash is null and a.verification_expires_at is null)=1",
  "then 'PASSWORD_CREATED_LOGIN_PENDING'",
  "when (select count(*) from platform.registration_applicant_accounts a",
  "join platform.school_registrations r on r.id=a.registration_id",
  "where r.school_name='QA Applicant Verified Email Pilot' and a.verified_at is null)=1",
  "then 'EMAIL_VERIFICATION_PENDING' else 'BLOCKED' end"
].join(" ");
export function classify(value){
  const status=String(value||"").trim();
  if(!["VERIFIED_SIGNED_IN","PASSWORD_CREATED_LOGIN_PENDING","EMAIL_VERIFICATION_PENDING"].includes(status))refuse();
  return Object.freeze({
    status,
    accepted:status==="VERIFIED_SIGNED_IN",
    passwordCreated:status!=="EMAIL_VERIFICATION_PENDING",
    applicantLoginVerified:status==="VERIFIED_SIGNED_IN",
    noTenantProvisioned:true,
    productionUnmodified:true
  });
}
export function run(env=process.env,exec=readQaSql){
  assertScope(env);
  const result=classify(exec(QUERY,env));
  console.log(JSON.stringify(result));
  if(!result.accepted){
    console.error("Staging verification still incomplete: follow the applicant email link, create password and sign in.");
    process.exitCode=2;
  }
  return result;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{run();}catch{console.error("Protected read-only applicant redemption audit refused.");process.exitCode=1;}
}
