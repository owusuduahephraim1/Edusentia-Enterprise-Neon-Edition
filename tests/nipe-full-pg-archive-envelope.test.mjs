import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {Readable,Writable} from "node:stream";
import {mkdtemp,readFile,writeFile,open,readdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {
 sealFullPgStream,authenticateFullPgArchive,unsealVerifiedFullPgToWritable,
 FullPgEnvelopeError
} from "../scripts/nipe-full-pg-archive-envelope.mjs";

const TEST_KEY="46".repeat(32);
const synthetic=Buffer.from("SYNTHETIC POSTGRESQL CUSTOM ARCHIVE DATA - NEVER NIS PRODUCTION\n".repeat(14));
const sha=value=>createHash("sha256").update(value).digest("hex");
const createPlace=async t=>{
 const root=await mkdtemp(join(tmpdir(),"nis-pg-envelope-synthetic-"));
 t.after(async()=>rm(root,{recursive:true,force:true}));
 return join(root,"synthetic-archive.nipg");
};
const collector=()=>{
 const pieces=[];return {
  stream:new Writable({write(chunk,encoding,callback){pieces.push(Buffer.from(chunk));callback();}}),
  contents:()=>Buffer.concat(pieces)
 };
};
test("synthetic archive is encrypted at rest, authenticated and delivered through a stream",async t=>{
 const path=await createPlace(t);
 const sealed=await sealFullPgStream({
  input:Readable.from([synthetic.subarray(0,9),synthetic.subarray(9)]),
  outputPath:path,keyHex:TEST_KEY
 });
 assert.equal(sealed.format,"NIPG01");
 assert.equal(sealed.unencryptedSourceSha256,sha(synthetic));
 assert.equal(sealed.unencryptedSourceBytes,synthetic.length);
 assert.equal(sealed.realRestorationCertified,false);
 const artifact=await readFile(path);
 assert.equal(artifact.subarray(0,6).toString("ascii"),"NIPG01");
 assert.equal(artifact.includes(Buffer.from("SYNTHETIC POSTGRESQL")),false);
 assert.equal(sealed.encryptedArtifactSha256,sha(artifact));
 const proof=await authenticateFullPgArchive({encryptedPath:path,keyHex:TEST_KEY});
 assert.equal(proof.authenticated,true);
 assert.equal(proof.plaintextSha256,sha(synthetic));
 assert.equal(proof.plaintextBytes,synthetic.length);
 const collected=collector();
 const result=await unsealVerifiedFullPgToWritable({
  encryptedPath:path,keyHex:TEST_KEY,verified:proof,writable:collected.stream
 });
 assert.equal(result.authenticatedTwice,true);
 assert.deepEqual(collected.contents(),synthetic);
 assert.equal(result.realRestorationCertified,false);
});
test("tampered archive cannot authenticate and cannot be restored",async t=>{
 const path=await createPlace(t);
 await sealFullPgStream({input:Readable.from([synthetic]),outputPath:path,keyHex:TEST_KEY});
 const fd=await open(path,"r+");
 try{
  const b=Buffer.alloc(1);await fd.read(b,0,1,30);b[0]^=0x10;
  await fd.write(b,0,1,30);
 }finally{await fd.close();}
 await assert.rejects(()=>authenticateFullPgArchive({encryptedPath:path,keyHex:TEST_KEY}),
  /FULL_PG_ENVELOPE_PROCESSING_FAILED/);
});
test("failed pg_dump must never publish an authenticated partial archive",async t=>{
 const path=await createPlace(t);
 await assert.rejects(()=>sealFullPgStream({
  input:Readable.from([synthetic]),outputPath:path,keyHex:TEST_KEY,
  verifySourceCompleted:async()=>{throw Error("SIMULATED_PG_DUMP_EXIT_NONZERO");}
 }),/FULL_PG_ENVELOPE_PROCESSING_FAILED/);
 assert.deepEqual(await readdir(path.slice(0,path.lastIndexOf("/"))),[]);
});
test("successfully completed pg_dump source can publish an authenticated archive",async t=>{
 const path=await createPlace(t);
 let verified=false;
 const sealed=await sealFullPgStream({
  input:Readable.from([synthetic]),outputPath:path,keyHex:TEST_KEY,
  verifySourceCompleted:async()=>{verified=true;}
 });
 assert.equal(verified,true);
 assert.equal(sealed.unencryptedSourceSha256,sha(synthetic));
 const proof=await authenticateFullPgArchive({encryptedPath:path,keyHex:TEST_KEY});
 assert.equal(proof.authenticated,true);
});
test("wrong key refuses authentication and cannot be used to restore",async t=>{
 const path=await createPlace(t);
 await sealFullPgStream({input:Readable.from([synthetic]),outputPath:path,keyHex:TEST_KEY});
 await assert.rejects(()=>authenticateFullPgArchive({
  encryptedPath:path,keyHex:"ab".repeat(32)}),FullPgEnvelopeError);
 const c=collector();
 await assert.rejects(()=>unsealVerifiedFullPgToWritable({
  encryptedPath:path,keyHex:TEST_KEY,verified:null,writable:c.stream
 }),/FULL_PG_AUTHENTICATION_REQUIRED/);
 assert.equal(c.contents().length,0);
});
test("immutable output never overwrites an existing archived object",async t=>{
 const path=await createPlace(t);
 const original=Buffer.from("DO NOT OVERWRITE EXISTING SCHOOL BACKUP");
 await writeFile(path,original);
 await assert.rejects(()=>sealFullPgStream({
  input:Readable.from([synthetic]),outputPath:path,keyHex:TEST_KEY
 }),/FULL_PG_ENVELOPE_PROCESSING_FAILED/);
 assert.deepEqual(await readFile(path),original);
 assert.deepEqual(await readdir(path.slice(0,path.lastIndexOf("/"))),["synthetic-archive.nipg"]);
});
test("snapshot changed after authentication is refused before emitting any bytes",async t=>{
 const path=await createPlace(t);
 await sealFullPgStream({input:Readable.from([synthetic]),outputPath:path,keyHex:TEST_KEY});
 const proof=await authenticateFullPgArchive({encryptedPath:path,keyHex:TEST_KEY});
 const fd=await open(path,"r+");
 try{
  const before=Buffer.alloc(1);
  await fd.read(before,0,1,19);
  // XOR ensures the ciphertext byte changes regardless of its random value.
  const changed=Buffer.from([before[0]^0xff]);
  await fd.write(changed,0,1,19);
 }finally{await fd.close();}
 const c=collector();
 await assert.rejects(()=>unsealVerifiedFullPgToWritable({
  encryptedPath:path,keyHex:TEST_KEY,verified:proof,writable:c.stream
 }),/FULL_PG_ARTIFACT_CHANGED_AFTER_VERIFY/);
 assert.equal(c.contents().length,0);
});
test("invalid key or empty input cannot create a certified artifact",async t=>{
 const path=await createPlace(t);
 await assert.rejects(()=>sealFullPgStream({
  input:Readable.from([synthetic]),outputPath:path,keyHex:"short"
 }),/FULL_PG_32_BYTE_KEY_REQUIRED/);
 await assert.rejects(()=>sealFullPgStream({
  input:Readable.from([]),outputPath:path,keyHex:TEST_KEY
 }),/FULL_PG_ARCHIVE_EMPTY/);
 assert.deepEqual(await readdir(path.slice(0,path.lastIndexOf("/"))),[]);
});
test("encrypted object cannot replace a full restore proof",async t=>{
 const path=await createPlace(t);
 const result=await sealFullPgStream({
  input:Readable.from([randomBytes(1024)]),outputPath:path,keyHex:TEST_KEY
 });
 assert.equal(result.containsR2Files,false);
 assert.equal(result.productionDatabaseRestored,false);
 assert.equal(result.realRestorationCertified,false);
 const text=await readFile(path);
 assert.notEqual(text.toString("hex").includes("SYNTHETIC"),true);
});
