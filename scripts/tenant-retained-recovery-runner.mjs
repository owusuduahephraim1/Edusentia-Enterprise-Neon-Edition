import {join, resolve} from "node:path";
import {execFile, spawn} from "node:child_process";
import {promisify} from "node:util";
import {S3Client, GetObjectCommand} from "@aws-sdk/client-s3";
import {retainPgArchive, retrievePgArchive} from "./tenant-retained-pg-archive.mjs";
import {unsealVerifiedFullPgToWritable} from "./tenant-full-pg-archive-envelope.mjs";
import {mintScopedTenantR2Session} from "./tenant-recovery-r2-credentials.mjs";
import {makeTenantR2Adapters} from "./tenant-recovery-r2-provider.mjs";
import {assertPhysicalRecoveryRuntime} from "./tenant-genuine-physical-recovery.mjs";
import {attestProductionTenantNeon} from "./tenant-recovery-neon-attest.mjs";
import {fullTenantPostgresRecovery, readTrustedTenantRegistry} from "./tenant-full-pg-isolated-executor.mjs";
import {inspectRecoveredTenantSql} from "./tenant-recovery-sql-qa.mjs";

async function run() {
  const env = process.env;
  const identity = {tenantId:env.EDUSENTIA_RECOVERY_TENANT_ID, tenantCode:env.EDUSENTIA_RECOVERY_TENANT_CODE,
    databaseName:env.EDUSENTIA_RECOVERY_DATABASE_NAME, runId:env.EDUSENTIA_RECOVERY_RUN_ID};
  const args = {identity, archiveKey:env.EDUSENTIA_RECOVERY_PG_KEY_HEX, manifestKey:env.EDUSENTIA_RECOVERY_MANIFEST_KEY_HEX};
  if (process.argv[2] === "capture") {
    const requested = assertPhysicalRecoveryRuntime(env);
    const registered = await readTrustedTenantRegistry({env, requested});
    const provider = await attestProductionTenantNeon({env});
    if (!provider.providerAttested || !provider.noNeonWrites) throw new Error();
    const {target} = await makeTenantR2Adapters({env,tenantId:requested.tenantId});
    const capturedAt = new Date().toISOString();
    const db = await fullTenantPostgresRecovery({env, requested, registered});
    await inspectRecoveredTenantSql({env,requested,registered,restored:db});
    await retainPgArchive({...args,file:db.encryptedFile,store:target,capturedAt});
    return "Retained and read back an encrypted database archive.";
  }
  if (process.argv[2] !== "restore") throw new Error();
  const dir = resolve(env.RUNNER_TEMP, "edusentia-recovery");
  const socket = join(dir, "socket");
  if (env.EDUSENTIA_RECOVERY_LOCAL_PG_SOCKET !== socket || env.EDUSENTIA_RECOVERY_PRIVATE_DIR !== dir ||
      env.EDUSENTIA_RECOVERY_TARGET_BUCKET !== "edusentia-platform-recovery") throw new Error();
  const session = await mintScopedTenantR2Session({env,tenantId:identity.tenantId,bucket:env.EDUSENTIA_RECOVERY_TARGET_BUCKET,
    parentAccessKeyId:env.EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID,permission:"object-read-only",ttlSeconds:3600});
  const client = new S3Client({region:"auto",forcePathStyle:true,
    endpoint:"https://"+env.EDUSENTIA_RECOVERY_CF_ACCOUNT_ID+".r2.cloudflarestorage.com",
    credentials:{accessKeyId:session.accessKeyId,secretAccessKey:session.secretAccessKey,sessionToken:session.sessionToken}});
  const store = {async get(key) {
    const object = await client.send(new GetObjectCommand({Bucket:session.bucket,Key:key}));
    if (!Number.isSafeInteger(object.ContentLength) || object.ContentLength > 8*1024*1024) throw new Error();
    return object.Body.transformToByteArray();
  }};
  const file = join(dir,"retained.edpg");
  const {proof} = await retrievePgArchive({...args,file,store});
  const pg = {PATH:env.PATH,PGHOST:socket,PGPORT:"5432",PGUSER:"recovery_local",
    PGDATABASE:"tenant_recovery_"+identity.runId.replaceAll("-","").slice(0,28)};
  const sql = async statement => (await promisify(execFile)("psql",["-XAtw","-v","ON_ERROR_STOP=1","-c",statement],{env:pg})).stdout.trim();
  if (await sql("SELECT current_database()||'|'||current_user||'|'||(SELECT count(*) FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema'))") !== pg.PGDATABASE+"|recovery_local|0") throw new Error();
  const child = spawn("pg_restore",["--single-transaction","--exit-on-error","--no-owner","--no-acl","--no-password","--dbname="+pg.PGDATABASE],{env:pg,stdio:["pipe","ignore","ignore"]});
  const done = new Promise((ok,bad)=>{child.once("error",bad);child.once("close",code=>code===0?ok():bad(new Error()));});
  await Promise.all([done,unsealVerifiedFullPgToWritable({encryptedPath:file,keyHex:args.archiveKey,verified:proof,writable:child.stdin})]);
  await sql("BEGIN; DELETE FROM authn.login_challenges; DELETE FROM authn.sessions; COMMIT;");
  if (await sql("SELECT tenant_code FROM public.school_settings") !== identity.tenantCode ||
      await sql("SELECT (SELECT count(*) FROM authn.sessions)+(SELECT count(*) FROM authn.login_challenges)") !== "0" ||
      await sql("SELECT count(*) FROM storage.object_metadata WHERE tenant_id IS DISTINCT FROM '"+identity.tenantId+"'::uuid") !== "0") throw new Error();
  return "Restored the retained database on the private socket and verified school identity and session invalidation.";
}
try { console.log(await run()); }
catch { console.error("Retained database operation failed."); process.exitCode=1; }
