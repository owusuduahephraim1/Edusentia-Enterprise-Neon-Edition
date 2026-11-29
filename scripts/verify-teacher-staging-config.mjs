// Fail-closed checks before deploying Teacher Library to a separate Cloudflare environment.
import fs from "node:fs";
import {fileURLToPath} from "node:url";

export const STAGING_BUCKET="edusentia-teacher-library-staging";
export const STAGING_WORKER="edusentia-enterprise-neon-api-staging";
// Main Neon branch endpoint confirmed in the production project on 2026-11-29.
// Keep the legacy production/parity endpoint blocked as well; do not rely on
// the user-supplied expectedHost to identify a production database.
const FORBIDDEN_HOSTS=new Set([
  "ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech",
  "ep-shy-meadow-b5e4d9e4.c-7.us-east-2.aws.neon.tech"
]);
const APPROVED_STAGING_HOST="ep-tiny-firefly-b5oqym1l.c-7.us-east-2.aws.neon.tech"; // Neon branch br-lingering-snow-b5xign77
const allowedTenant=/^edusentia_(?:[a-z0-9]+_)?\d{6}$/;

export function verifyStaging({config,databaseUrl,adminDatabaseUrl,expectedHost,tenantDatabase}){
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
  if(host!==url.hostname||host!==admin.hostname||FORBIDDEN_HOSTS.has(host)||
     host!==APPROVED_STAGING_HOST||host.includes("-pooler.")||!host.endsWith(".neon.tech"))
    throw Error("Staging Neon host mismatch or unsafe endpoint");
  for(const connection of [url,admin]){
    if(!["postgres:","postgresql:"].includes(connection.protocol)||connection.pathname!=="/edusentia"||
      !connection.username||!connection.password)
      throw Error("Staging connections must be password-authenticated direct Neon master URLs");
  }
  if(url.username!=="edusentia_worker_login"||admin.username!=="edusentia_runtime"||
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
    tenantDatabase:process.env.TEACHER_STAGING_TENANT
  });
  process.stdout.write("Staging preflight passed: "+r.stagingWorker+
    ", bucket "+r.stagingBucket+", host "+r.host+
    ", isolated tenant "+r.tenantDatabase+"\n");
}
