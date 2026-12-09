import {join, resolve} from "node:path";
import {S3Client, GetObjectCommand} from "@aws-sdk/client-s3";
import {retainFiles,restoreFiles} from "./tenant-retained-files.mjs";
import {retainPgArchive, retrievePgArchive} from "./tenant-retained-pg-archive.mjs";
import {restoreVerifiedDatabase} from "./tenant-retained-local-restore.mjs";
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
    const {source,target} = await makeTenantR2Adapters({env,tenantId:requested.tenantId});
    const capturedAt = new Date().toISOString();
    const db = await fullTenantPostgresRecovery({env, requested, registered});
    await inspectRecoveredTenantSql({env,requested,registered,restored:db});
    await retainFiles({identity,keys:db.protectedObjectKeys,source,store:target,manifestKey:args.manifestKey});
    await retainPgArchive({...args,file:db.encryptedFile,store:target,capturedAt});
    return "Retained the encrypted database archive and its protected file inventory.";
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
  const keys = await restoreVerifiedDatabase({file, proof, identity, archiveKey:args.archiveKey, socket});
  await restoreFiles({identity,keys,store,manifestKey:args.manifestKey,output:join(dir,"retained-files")});
  return "Restored version-matched protected files and the retained database on the private socket and verified school identity and session invalidation.";
}
try { console.log(await run()); }
catch { console.error("Retained database operation failed."); process.exitCode=1; }
