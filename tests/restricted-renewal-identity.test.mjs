import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";

const helper=fs.readFileSync("worker/src/renewal-db.ts","utf8");
const platform=fs.readFileSync("worker/src/platform-routes.ts","utf8");
const types=fs.readFileSync("worker/src/types.ts","utf8");
const release=fs.readFileSync(".github/workflows/deploy-worker.yml","utf8");
const staging=fs.readFileSync(".github/workflows/teacher-library-staging.yml","utf8");
const schoolRoutes=fs.readFileSync("worker/src/routes.ts","utf8");
const tenantDb=fs.readFileSync("worker/src/tenant-db.ts","utf8");
const source=stripTypeScriptTypes(helper,{mode:"transform"})
  .replace(/^import .*?;$/gm,"")
  .replace(/^export /gm,"");
const {validatedRenewalDatabaseUrl}=vm.runInNewContext(
  source+"\n({validatedRenewalDatabaseUrl})",
  {URL,Error,Object,String,Number},
  {filename:"restricted-renewal-identity.js"}
);
const legacy="postgresql://edusentia_runtime:maintenance@ep-restricted.neon.tech/edusentia?sslmode=require";
const restricted="postgresql://edusentia_worker_login:synthetic@ep-restricted-pooler.neon.tech/edusentia?sslmode=require";

test("separate restricted URL accepts only same Neon host, existing login wrapper and master database",()=>{
 assert.equal(validatedRenewalDatabaseUrl(restricted,legacy),restricted);
 assert.equal(validatedRenewalDatabaseUrl(restricted.replace("postgresql:","postgres:"),legacy),
   restricted.replace("postgresql:","postgres:"));
 for(const candidate of [
   "",
   legacy,
   restricted.replace("edusentia_worker_login","edusentia_runtime"),
   restricted.replace("edusentia_worker_login","edusentia_worker_runtime"),
   restricted.replace("edusentia_worker_login","edusentia_owner"),
   restricted.replace(":synthetic@",":@"),
   restricted.replace("/edusentia?","/edusentia_nis_000001?"),
   restricted.replace("ep-restricted-pooler.neon.tech","ep-unrelated-pooler.neon.tech"),
   restricted.replace("sslmode=require","sslmode=disable"),
   restricted.replace("?sslmode=require",""),
   restricted.replace("postgresql:","http:")
 ]){
   assert.throws(()=>validatedRenewalDatabaseUrl(candidate,legacy),
     /Restricted renewal database identity is not configured or verified/,
     "Must reject "+candidate.replace(/:[^:@]+@/g,":***@"));
 }
 assert.throws(()=>validatedRenewalDatabaseUrl(restricted,undefined),
   /Restricted renewal database identity/);
});

test("renewal endpoints use only the restricted master identity after AAL2 auth",()=>{
 const begin=platform.indexOf("// Master-only licence renewal preparation.");
 const end=platform.indexOf("  let id=uuidPath(p,/^\\/api\\/platform\\/registrations",begin);
 assert.ok(begin>=0&&end>begin);
 const section=platform.slice(begin,end);
 assert.equal((section.match(/await renewalSql\`/g)||[]).length,5);
 assert.equal((section.match(/await sql\`/g)||[]).length,0,
   "Renewal endpoint must never fall back to privileged legacy DATABASE_URL");
 assert.equal((section.match(/const renewalSql=await restrictedRenewalDb\(env\);/g)||[]).length,3);
 assert.ok(platform.indexOf("const ctx=await authed(request,env)") < begin,
   "Protected admin AAL2 must execute before the separate connection");
 assert.match(helper,/current_user as role,current_database\(\) as db/);
 assert.match(helper,/rolbypassrls/);
 assert.match(helper,/not has_table_privilege\(current_user/);
 assert.match(helper,/Number\(row\?\.allowed_rpcs\)!==4/);
 assert.match(helper,/edusentia_worker_login/);
 assert.match(types,/LICENSE_RENEWAL_DATABASE_URL\?: string/);
 assert.doesNotMatch(helper,/neon\(env\.DATABASE_URL\)/);
});

test("legacy academic and finance access still uses old credential pending full tenant parity",()=>{
 assert.match(tenantDb,/neon\(databaseUrl\(env\.DATABASE_URL,databaseName\)\)/);
 assert.match(schoolRoutes,/const ctx=await authed\(request,env\)/);
 assert.doesNotMatch(schoolRoutes,/LICENSE_RENEWAL_DATABASE_URL/);
 assert.match(release,/LICENSE_RENEWAL_DATABASE_URL/);
 const secret=release.indexOf("Require isolated renewal database secret before Worker publication");
 const deploy=release.indexOf("Final deploy and live health check");
 const npm=release.indexOf("name: Install dependencies");
 assert.ok(npm>0&&secret>npm&&deploy>secret,
   "Restricted secret-name gate must be after dependencies and before publication");
 assert.match(release,/edusentia_worker_login/);
 assert.match(release,/not has_table_privilege\('edusentia_worker_login'/);
 assert.doesNotMatch(release,/not has_table_privilege\('edusentia_runtime','platform\.license_renewal_proposals'/);
});

test("never expose secrets in error messages, logs or repository source",()=>{
 assert.doesNotMatch(helper,/console\.(log|error|warn)/);
 assert.doesNotMatch(helper,/throw .*restrictedRaw/);
 assert.doesNotMatch(helper,/throw .*primaryRaw/);
 assert.doesNotMatch(helper,/return neon\(env\.DATABASE_URL\)/);
});


test("renewal PR staging deployment is opt-in, QA-credentialed and denied to anonymous users",()=>{
 assert.match(staging,/vars\.LICENSE_RENEWAL_STAGING_PR_ENABLED == 'true'/);
 assert.match(staging,/github\.head_ref == 'feat\/license-renewal-management-centre'/);
 assert.match(staging,/secrets\.LICENSE_RENEWAL_STAGING_NEON_URL/);
 assert.match(staging,/LICENSE_RENEWAL_STAGING_NEON_URL/);
 assert.match(staging,/direct\(renewal\.hostname\)!==direct\(primary\.hostname\)/);
 assert.match(staging,/current_user='edusentia_worker_login'/);
 assert.match(staging,/0025l_license_renewal_management/);
 assert.match(staging,/0025m_license_renewal_runtime_grants/);
 assert.match(staging,/secrets\.LICENSE_RENEWAL_DATABASE_URL=process\.env\.LICENSE_RENEWAL_STAGING_NEON_URL/);
 assert.match(staging,/code.*!= 401|\[ "\$code" != 401 \]|\[ "\$code" != '401' \]/);
 assert.match(staging,/RENEWAL_STAGING:/);
 // Renewal must keep MFA-only access while backup-only staging may exclude
 // unrelated teacher login. Both alternatives still use protected QA bindings.
 assert.match(staging,/if \[ "\$RENEWAL_STAGING" = "true" \]; then/);
 assert.match(staging,/RENEWAL_STAGING.*===? "true"|Renewal-only staging: Teacher Library sign-in checks excluded/);
 assert.match(staging,/elif \[ "\$\{GITHUB_HEAD_REF:-\}" = "fix\/backup-verify-cpu-resumable-20261206" \]; then/);
 assert.match(staging,/Synthetic QA teacher account configuration is required before staging deployment/);
 assert.match(staging,/if: env\.RENEWAL_STAGING != 'true'/);
 assert.match(staging,/Teacher Library sign-in checks excluded/);
 assert.match(staging,/Pending:.*Platform Super Admin MFA/);
 assert.match(staging,/--env staging --secrets-file/);
 assert.match(staging,/--experimental-auto-create=false/);
 assert.doesNotMatch(staging,/wrangler secret put LICENSE_RENEWAL_DATABASE_URL(?!.*--env staging)/);
});
