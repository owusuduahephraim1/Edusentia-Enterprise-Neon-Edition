import test from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {SOURCE,CLEANROOM,assertSourceAndTarget,assertCleanroomEmpty,
 validateRecoveryConnection,encryptFixture,decryptNisb2,sha256Hex,
 validateManifest,verifyPortableArchive} from '../scripts/nipe-isolated-recovery-contract.mjs';

const secret='synthetic-test-only-NOT-A-PRODUCTION-KEY-0123456789';
const enc=new TextEncoder();
async function fixture(){
 const payload={metadata:{backup_id:SOURCE.backupId,backup_key:'synthetic-example-001'},
  tables:{school_settings:[{school_name:'SYNTHETIC TEST ACADEMY'}],
   students:[{id:'synthetic-student-A'},{id:'synthetic-student-B'}]},
  auth_users:[{id:'synthetic-only-user',password_hash:null}]};
 const db=enc.encode(JSON.stringify(payload));
 const photos=[
  {source_bucket:'student-photos',source_path:'synthetic/student-a.png',
   backup_path:'full/synthetic-example-001/storage/student-photos/synthetic/student-a.png.nisb',
   content_type:'image/png',original_size:6,checksum:sha256Hex(enc.encode('fake-A'))},
  {source_bucket:'school-branding',source_path:'synthetic/logo.png',
   backup_path:'full/synthetic-example-001/storage/school-branding/synthetic/logo.png.nisb',
   content_type:'image/png',original_size:6,checksum:sha256Hex(enc.encode('fake-B'))}
 ];
 const manifest={format_version:2,schema_version:'7.4.0',
  backup_id:SOURCE.backupId,backup_key:'synthetic-example-001',
  generated_at:'2026-12-08T00:00:00Z',
  encryption:{algorithm:'AES-256-GCM',payload_format:'NISB2'},
  database:{checksum:sha256Hex(db),row_counts:{school_settings:1,students:2,auth_users:1},
   path:'full/synthetic-example-001/database/database.json.gz.nisb'},
  storage:{buckets:['student-photos','school-branding'],
   object_counts:{'student-photos':1,'school-branding':1},objects:photos}};
 const map=new Map([
  [photos[0].backup_path,await encryptFixture(enc.encode('fake-A'),secret)],
  [photos[1].backup_path,await encryptFixture(enc.encode('fake-B'),secret)]
 ]);
 return {encryptedManifest:await encryptFixture(enc.encode(JSON.stringify(manifest)),secret),
  encryptedDatabase:await encryptFixture(gzipSync(db),secret),
  loadEncryptedObject:async path=>map.get(path),
  secret,manifest,payload,map,photos};
}
test('recovery target is a separate protected QA branch with no application tables',()=>{
 assert.equal(assertSourceAndTarget(),true);
 assert.equal(assertCleanroomEmpty({userTableCount:0,branchProtected:true}),true);
 assert.throws(()=>assertCleanroomEmpty({userTableCount:1,branchProtected:true}),/RECOVERY_TARGET_NOT_CLEAN/);
 assert.throws(()=>assertCleanroomEmpty({userTableCount:0,branchProtected:false}),/RECOVERY_TARGET_NOT_CLEAN/);
 assert.throws(()=>assertSourceAndTarget({target:{...CLEANROOM,host:SOURCE.host}}),/RECOVERY_IDENTITY_MISMATCH/);
 assert.notEqual(SOURCE.project,CLEANROOM.project);
});
test('Neon recovery URL only permits exact dedicated QA host, database and TLS',()=>{
 const qa='postgresql://edusentia_owner:fake-password@'+CLEANROOM.host+':5432/'+CLEANROOM.database+'?sslmode=require';
 assert.equal(validateRecoveryConnection(qa).identity_verified,true);
 for(const url of [
  qa.replace(CLEANROOM.host,SOURCE.host),
  qa.replace(CLEANROOM.database,SOURCE.database),
  qa.replace('sslmode=require','sslmode=disable'),
  qa.replace(':5432',':6432'),
  qa.replace('sslmode=require','sslmode=require&hostaddr=127.0.0.1'),
  'not-a-url'
 ])assert.throws(()=>validateRecoveryConnection(url));
});
test('NISB2 AES-GCM roundtrip matches current Worker format and refuses tampering',async()=>{
 const plain=enc.encode('ONLY SYNTHETIC ENCRYPTION FIXTURE');
 const sealed=await encryptFixture(plain,secret);
 assert.equal(Buffer.from(sealed.subarray(0,5)).toString(),'NISB2');
 assert.equal(Buffer.from(await decryptNisb2(sealed,secret)).toString(),'ONLY SYNTHETIC ENCRYPTION FIXTURE');
 const tampered=new Uint8Array(sealed);tampered[tampered.length-1]^=1;
 await assert.rejects(()=>decryptNisb2(tampered,secret),/RECOVERY_DECRYPT_AUTHENTICATION_FAILED/);
 await assert.rejects(()=>decryptNisb2(sealed,'bad production guess'),/RECOVERY_KEY_UNAVAILABLE/);
});
test('complete synthetic archive validates DB counts and every encrypted R2 object',async()=>{
 const f=await fixture();
 const result=await verifyPortableArchive(f);
 assert.deepEqual({
  verified:result.verification,rows:result.declaredRows,
  objects:result.storageObjectsVerified,storageBytes:result.decryptedStorageBytesVerified
 },{
  verified:'SYNTHETIC_OR_PRIVATE_ARCHIVE_VERIFIED',
  rows:4,objects:2,storageBytes:12
 });
 assert.equal(result.restoredIntoNeon,false);
 assert.equal(result.productionDatabaseTouched,false);
 assert.equal(result.keyExported,false);
 assert.ok(!JSON.stringify(result).includes('SYNTHETIC TEST ACADEMY'));
 assert.ok(!JSON.stringify(result).includes(secret));
});
test('manifest must match owner-approved backup and deny path traversal/duplicates',async()=>{
 const f=await fixture();
 assert.throws(()=>validateManifest({...f.manifest,backup_id:'00000000-0000-0000-0000-000000000000'}),/RECOVERY_MANIFEST_IDENTITY_MISMATCH/);
 const duplicate={...f.manifest,storage:{...f.manifest.storage,
  objects:[f.manifest.storage.objects[0],f.manifest.storage.objects[0]]}};
 assert.throws(()=>validateManifest(duplicate),/RECOVERY_STORAGE_DUPLICATE/);
 const unsafe={...f.manifest,storage:{...f.manifest.storage,
  objects:[{...f.photos[0],source_path:'../private-data'}]}};
 assert.throws(()=>validateManifest(unsafe),/RECOVERY_PATH_INVALID/);
});
test('tampered R2 ciphertext fails instead of partial success',async()=>{
 const f=await fixture();
 const corrupted=new Map(f.map),t=new Uint8Array(corrupted.get(f.photos[0].backup_path));
 t[t.length-1]^=2;corrupted.set(f.photos[0].backup_path,t);
 await assert.rejects(()=>verifyPortableArchive({...f,
  loadEncryptedObject:async path=>corrupted.get(path)}),/RECOVERY_DECRYPT_AUTHENTICATION_FAILED/);
});
test('checksum and row-count mismatches refuse restore certification',async()=>{
 const f=await fixture();
 const mutated={...f.manifest,database:{...f.manifest.database,checksum:'0'.repeat(64)}};
 const modifiedCipher=await encryptFixture(enc.encode(JSON.stringify(mutated)),secret);
 await assert.rejects(()=>verifyPortableArchive({...f,encryptedManifest:modifiedCipher}),
 /RECOVERY_DATABASE_CHECKSUM_MISMATCH/);
 const badRows={...f.manifest,database:{...f.manifest.database,
  row_counts:{...f.manifest.database.row_counts,students:3}}};
 const countCipher=await encryptFixture(enc.encode(JSON.stringify(badRows)),secret);
 await assert.rejects(()=>verifyPortableArchive({...f,encryptedManifest:countCipher}),
 /RECOVERY_ROW_COUNT_MISMATCH/);
});
test('contract cannot mutate Cloudflare R2 or either Neon database',()=>{
 const source=readFileSync('scripts/nipe-isolated-recovery-contract.mjs','utf8');
 assert.doesNotMatch(source,/https?:\/\/api\.cloudflare|wrangler\s+(deploy|secret)/);
 assert.doesNotMatch(source,/CREATE\s+DATABASE|DROP\s+DATABASE|INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+[a-z]/i);
 assert.doesNotMatch(source,/console\.log\(/);
 assert.match(source,/restoredIntoNeon:false/);
});
