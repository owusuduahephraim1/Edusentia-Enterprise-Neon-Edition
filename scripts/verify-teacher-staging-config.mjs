// Fail-closed checks before deploying Teacher Library to a separate Cloudflare environment.
import fs from "node:fs";
import {fileURLToPath} from "node:url";

export const STAGING_BUCKET="edusentia-teacher-library-staging";
export const STAGING_WORKER="edusentia-enterprise-neon-api-staging";
// Forbid all known live and copied-data Neon hosts, including the historical
// PRIVATE SQL-validation branch. A clean QA host is approved separately in the
// GitHub Actions staging environment, then fully scanned before any deployment.
const FORBIDDEN_HOSTS=new Set([
  "ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech", // production
  "ep-shy-meadow-b5e4d9e4.c-7.us-east-2.aws.neon.tech", // legacy parity
  "ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech" // copied-data SQL validation
]);
const allowedHost=/^ep-[a-z0-9-]+\.c-\d+\.us-east-2\.aws\.neon\.tech$/;
const allowedTenant=/^edusentia_qa_[0-9]{6}$/;

export function verifyStaging({config,databaseUrl,adminDatabaseUrl,expectedHost,requestedHost,tenantDatabase}){
  if(!config?.env?.staging)throw Error("Explicit staging Wrangler environment is required");
  if(config.name!=="edusentia-enterprise-neon-api")
    throw Error("Unexpected Worker application identity");
  const env=config.env.staging;
  const productionBucket=config.r2_buckets?.find(x=>x.binding==="OBJECTS")?.bucket_name;
  const stagingBucket=env.r2_buckets?.find(x=>x.binding==="OBJECTS")?.bucket_name;
  if(productionBucket==="undefined"||!productionBucket||productionBucket===stagingBucket||
      stagingBucket!==STAGING_BUCKET)throw Error("Staging R2 must never reuse production storage");
  if(env.triggers?.crons?.length)throw Error("No scheduled production maintenance in staging");
  if(env.ai)throw Error("Staging must not have paid AI inference enabled by default");
  if(config.vars?.TURNSTILE_TEST_MODE==="true"||env.vars?.TURNSTILE_TEST_MODE!=="true")
    throw Error("Official Cloudflare test Turnstile must be isolated to synthetic-only staging");
  if(env.vars?.SESSION_COOKIE_NAME===config.vars?.SESSION_COOKIE_NAME)
    throw Error("Staging must use a different session cookie from production");
  if(!env.workers_dev)throw Error("Staging must deploy to a distinct workers.dev address");
  if(!databaseUrl||!expectedHost)throw Error("Staging Neon credentials and expected host are required");
  if(!allowedTenant.test(tenantDatabase||"")||
    tenantDatabase==="edusentia_tenant_template")
    throw Error("Select a valid isolated school tenant database");
  let url,admin;
  try{
    url=new URL(databaseUrl);
    admin=new URL(adminDatabaseUrl);
  }catch{throw Error("Valid separate Worker and maintenance Neon URLs are required");}
  const host=String(expectedHost).trim().toLowerCase();
  if(requestedHost && String(requestedHost).trim().toLowerCase()!==host)
    throw Error("Requested staging hostname must match independently approved GitHub Actions host");
  if(host!==url.hostname||host!==admin.hostname||FORBIDDEN_HOSTS.has(host)||
     !allowedHost.test(host)||host.includes("-pooler."))
    throw Error("Staging Neon host mismatch, copied-data branch or unsafe endpoint");
  for(const connection of [url,admin]){
    if(!["postgres:","postgresql:"].includes(connection.protocol)||connection.pathname!=="/edusentia"||
      !connection.username||!connection.password)
      throw Error("Staging connections must be password-authenticated direct Neon master URLs");
  }
  // Dedicated Paystack QA project has a managed, read-only MFA-independent
  // audit login. Existing Teacher/Ghana staging environments keep their
  // original maintenance-role requirement unchanged.
  const QA_HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech";
  const expectedAuditRole=host===QA_HOST?"edusentia_qa_auditor":"edusentia_runtime";
  if(url.username!=="edusentia_worker_login"||admin.username!==expectedAuditRole||
    databaseUrl===adminDatabaseUrl)
    throw Error("Staging Worker must use the restricted Worker login, never the maintenance role");
  return {host,tenantDatabase,stagingBucket,stagingWorker:STAGING_WORKER};
}
export function withDatabase(url,databaseName){
  const u=new URL(url);
  if(!allowedTenant.test(databaseName))throw Error("Unrecognized isolated tenant database");
  u.pathname="/"+databaseName;
  return u.toString();
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  const r=verifyStaging({
    config,databaseUrl:process.env.TEACHER_STAGING_WORKER_NEON_URL,
    adminDatabaseUrl:process.env.TEACHER_STAGING_ADMIN_NEON_URL,
    expectedHost:process.env.TEACHER_STAGING_EXPECTED_HOST,
    requestedHost:process.env.TEACHER_STAGING_REQUESTED_HOST,
    tenantDatabase:process.env.TEACHER_STAGING_TENANT
  });
  process.stdout.write("Staging preflight passed: "+r.stagingWorker+
    ", bucket "+r.stagingBucket+", host "+r.host+
    ", isolated tenant "+r.tenantDatabase+"\n");
}
