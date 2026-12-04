// Read-only protected staging readiness. Do not print secret values or URLs.
// No Cloudflare/Neon writes, no Paystack calls, no production deployment.
import fs from "node:fs";
import {verifyStaging} from "./verify-teacher-staging-config.mjs";

const requiredSecrets=[
  "TEACHER_STAGING_CF_API_TOKEN",
  "TEACHER_STAGING_CF_ACCOUNT_ID",
  "TEACHER_STAGING_WORKER_NEON_URL",
  "TEACHER_STAGING_ADMIN_NEON_URL",
  "TEACHER_STAGING_SESSION_PEPPER"
];
// Teacher accounts are owned by the MFA School System Administrator after
// authorised paid licence redemption. Their credentials must not be required
// to deploy the initial, restricted-only QA Administrator staging Worker.
const deferredTeacherSecrets=[
  "TEACHER_STAGING_QA_TEACHER_EMAIL",
  "TEACHER_STAGING_QA_TEACHER_PASSWORD"
];
const requiredVars=["TEACHER_STAGING_NEON_HOST","TEACHER_STAGING_QA_TENANT_CODE","TEACHER_STAGING_TENANT_DB"];
const missingSecrets=requiredSecrets.filter(k=>!String(process.env[k]||"").trim());
const missingVars=requiredVars.filter(k=>!String(process.env[k]||"").trim());
const configured=missingSecrets.length===0&&missingVars.length===0&&
  String(process.env.TEACHER_STAGING_SESSION_PEPPER||"").length>=32;
let isolation="NOT CHECKED",validated=false;
if(configured){
  try{
    const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
    const result=verifyStaging({
      config,
      databaseUrl:process.env.TEACHER_STAGING_WORKER_NEON_URL,
      adminDatabaseUrl:process.env.TEACHER_STAGING_ADMIN_NEON_URL,
      expectedHost:process.env.TEACHER_STAGING_NEON_HOST,
      requestedHost:"",
      tenantDatabase:process.env.TEACHER_STAGING_TENANT_DB
    });
    const stage=config.env.staging.vars;
    const blockedBilling=stage.BILLING_CHECKOUT_ENABLED==="false"&&
      stage.PAYSTACK_MODE==="disabled"&&stage.PAYSTACK_LIVE_APPROVED==="false";
    const restrictedStaging=stage.SCHOOL_ACCESS_GATE_ENABLED==="true"&&
      config.vars.SCHOOL_ACCESS_GATE_ENABLED==="false";
    validated=Boolean(result?.stagingWorker&&result?.stagingBucket&&blockedBilling&&restrictedStaging);
    isolation=validated?"CONFIGURATION PASSED: restricted licence, billing disabled":"NOT VERIFIED";
  }catch{
    isolation="FAILED / NEEDS REVIEW";
  }
}
const summary=[
  "### Edusentia Paystack/Cloudflare staging preflight (read only)",
  "",
  "**No production changes, no payment collection, no staging deployment.**",
  "",
  "**Required GitHub environment secrets missing:** "+
    (missingSecrets.length?missingSecrets.join(", "):"none"),
  "",
  "**Teacher login secrets:** deferred until the authenticated School Administrator creates the QA Teacher after paid licence redemption (not required for this admin-only stage).",
  "",
  "**Required GitHub environment variables missing:** "+
    (missingVars.length?missingVars.join(", "):"none"),
  "",
  "**Isolated Worker/Neon/R2 configuration:** "+isolation,
  "",
  "**Administrator-only restricted staging configuration ready:** "+
    (configured&&validated?"YES, pending inherited-data scan and resource ownership":"NO"),
  "",
  "The staged Cloudflare service, Paystack signing secret and separate test merchant credentials must also be verified.",
  ""
];
console.log("Staging preflight: missing secret NAMES=["+missingSecrets.join(", ")+"]"+
  ", missing variable NAMES=["+missingVars.join(", ")+"]"+
  ", isolation="+isolation+", teacher credentials deferred="+
  deferredTeacherSecrets.every(k=>!String(process.env[k]||"").trim())+
  ". No secret values printed.");
if(process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary.join("\n")+"\n");
