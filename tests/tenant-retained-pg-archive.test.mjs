import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {Readable} from "node:stream";
import {mkdtemp,rm,readFile,access} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {sealFullPgStream} from "../scripts/tenant-full-pg-archive-envelope.mjs";
import {retainPgArchive,retrievePgArchive} from "../scripts/tenant-retained-pg-archive.mjs";

test("retained chunks restore with no source, detect tampering, and preserve an existing output",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"retained-test-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const identity={tenantId:randomUUID(),tenantCode:"TST-000001",databaseName:"edusentia_tst_000001",runId:randomUUID()};
  const blobs=new Map();
  const store={async putNew(key,bytes){assert.ok(!blobs.has(key));blobs.set(key,Buffer.from(bytes));},
    async get(key){assert.ok(blobs.has(key));return blobs.get(key);}};
  const args={identity,store,archiveKey:randomBytes(32).toString("hex"),manifestKey:randomBytes(32).toString("hex")};
  const source=join(dir,"source"),file=join(dir,"restored");
  await sealFullPgStream({input:Readable.from([randomBytes(9*1024*1024)]),outputPath:source,keyHex:args.archiveKey});
  await retainPgArchive({...args,file:source,capturedAt:new Date().toISOString()});
  const original=await readFile(source);
  await rm(source);
  await retrievePgArchive({...args,file});
  assert.deepEqual(await readFile(file),original);
  await assert.rejects(retrievePgArchive({...args,file}),/EEXIST/);
  await rm(file);
  await assert.rejects(retrievePgArchive({...args,file,manifestKey:randomBytes(32).toString("hex")}),/authentication/);
  const key=[...blobs.keys()].find(k=>!k.endsWith(".json"));
  blobs.get(key)[10]^=1;
  await assert.rejects(retrievePgArchive({...args,file}),/chunk mismatch/);
  await assert.rejects(access(file),/ENOENT/);
});

test("offline R2 mint uses only the configured target parent",async()=>{
  const {mintScopedTenantR2Session}=await import("../scripts/tenant-recovery-r2-credentials.mjs");
  const env={
    EDUSENTIA_RECOVERY_CF_ACCOUNT_ID:"a".repeat(32),
    EDUSENTIA_RECOVERY_TARGET_BUCKET:"pilot-target",
    EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN:"synthetic-target-bearer-token",
    EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID:"synthetic-target-parent-id"
  };
  const args={env,tenantId:randomUUID(),bucket:"pilot-target",parentAccessKeyId:env.EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID,
    permission:"object-read-only",fetcher:async(_url,req)=>{
      assert.equal(req.headers.Authorization,"Bearer "+env.EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN);
      return {status:200,json:async()=>({success:true,result:{accessKeyId:"test",secretAccessKey:"test",sessionToken:"test"}})};
    }};
  await mintScopedTenantR2Session(args);
  await assert.rejects(mintScopedTenantR2Session({...args,bucket:"pilot-source"}),/CONFIGURATION_INVALID/);
});
