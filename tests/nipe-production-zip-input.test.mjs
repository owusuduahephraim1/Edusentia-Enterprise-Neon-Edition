import test from "node:test";
import assert from "node:assert/strict";
import {gzipSync} from "node:zlib";
import {readFileSync} from "node:fs";
import JSZip from "jszip";
import {inspectNipeProductionZip} from "../scripts/nipe-production-zip-input.mjs";
import {
 SOURCE,encryptFixture,sha256Hex
} from "../scripts/nipe-isolated-recovery-contract.mjs";

const secret="NEVER-PRODUCTION-SYNTHETIC-FIXTURE-SECRET-456789";
const enc=new TextEncoder();
const key="synthetic-nis-zip-20261208";

async function fixture({alterIndex,alterManifest,alterPayload,includeExtra}={}){
 const data={metadata:{backup_id:SOURCE.backupId,backup_key:key},
  tables:{school_settings:[{tenant_code:"NIS-000001",school_name:"SYNTHETIC ONLY NIS TEST"}],
    students:[{id:"fixture-student-1"}]},auth_users:[{id:"fixture-user-1"}]};
 if(alterPayload)alterPayload(data);
 const json=Buffer.from(JSON.stringify(data));
 const objectPlain=Buffer.from("FAKE STORED IMAGE BYTES");
 const item={source_bucket:"student-photos",source_path:"synthetic/logo 1.png",
  backup_path:"full/"+key+"/storage/student-photos/synthetic/logo%201.png.nisb",
  content_type:"image/png",original_size:objectPlain.length,
  checksum:sha256Hex(objectPlain)};
 const manifest={
  format_version:2,schema_version:"7.4.0",backup_id:SOURCE.backupId,
  backup_key:key,generated_at:"2026-12-08T00:00:00Z",
  encryption:{algorithm:"AES-256-GCM",payload_format:"NISB2"},
  database:{
   path:"full/"+key+"/database/database.json.gz.nisb",checksum:sha256Hex(json),
   row_counts:{school_settings:1,students:1,auth_users:1}
  },
  storage:{buckets:["student-photos"],
   object_counts:{"student-photos":1},objects:[item]}
 };
 if(alterManifest)alterManifest(manifest);
 const index={format_version:2,schema_version:"7.4.0",
  backup_id:SOURCE.backupId,backup_key:key,encrypted:true,
  manifest_path:"full/"+key+"/manifest.json.nisb",
  database_path:"full/"+key+"/database/database.json.gz.nisb"};
 if(alterIndex)alterIndex(index);
 const zip=new JSZip();
 zip.file("index.json",JSON.stringify(index));
 zip.file("manifest.json.nisb",await encryptFixture(enc.encode(JSON.stringify(manifest)),secret));
 zip.file("database/database.json.gz.nisb",await encryptFixture(gzipSync(json),secret));
 zip.file("storage/student-photos/synthetic/logo%201.png.nisb",
  await encryptFixture(objectPlain,secret));
 if(includeExtra)zip.file("unrelated-file.json","synthetic unexpected file");
 return zip.generateAsync({type:"uint8array",compression:"DEFLATE"});
}
const args=zipBytes=>({
 zipBytes,secret,expectedBackupId:SOURCE.backupId,
 expectedDatasetNames:["school_settings","students"]
});
test("real encrypted ZIP format may be fully verified in memory without restoring any data",async()=>{
 const report=await inspectNipeProductionZip(args(await fixture()));
 assert.deepEqual(report,{
  status:"NIS_ARCHIVE_INTEGRITY_VERIFIED_PROVENANCE_PENDING",
  productionSourceIndependentlyAttested:false,
  tenantCode:"NIS-000001",
  backupId:SOURCE.backupId,
  zipEntriesVerified:4,tableInventoriesVerified:3,rowCountsVerified:3,
  r2EncryptedObjectsVerified:1,
  r2OriginalBytesVerified:Buffer.byteLength("FAKE STORED IMAGE BYTES"),
  schemaVersion:"7.4.0",
  actualDatabaseRestorePerformed:false,actualR2RestorePerformed:false,
  realRestorationCertified:false,productionSystemModified:false
 });
 assert.doesNotMatch(JSON.stringify(report),/SYNTHETIC ONLY NIS TEST|NEVER-PRODUCTION/);
});
test("wrong backup identity, unexpected files or missing expected datasets all fail closed",async()=>{
 const good=await fixture();
 const extra=await fixture({includeExtra:true});
 await assert.rejects(
  ()=>inspectNipeProductionZip({...args(good),expectedBackupId:"00000000-0000-0000-0000-000000000000"}),
  /NIS_ZIP_INDEX_IDENTITY_MISMATCH/);
 await assert.rejects(
  ()=>inspectNipeProductionZip(args(extra)),
  /NIS_ZIP_INVENTORY_MISMATCH/);
 await assert.rejects(
  ()=>inspectNipeProductionZip({...args(good),expectedDatasetNames:["students"]}),
  /NIS_ZIP_DATASET_SCOPE_MISMATCH/);
});
test("tampered index or manifest locations cannot change archive scope",async()=>{
 const changed=await fixture({alterIndex:index=>{index.database_path="full/other/database/database.json.gz.nisb"}});
 await assert.rejects(()=>inspectNipeProductionZip(args(changed)),
  /NIS_ZIP_MANIFEST_INDEX_MISMATCH/);
 const bad=await fixture({alterManifest:m=>{m.storage.objects[0].backup_path="full/"+key+"/storage/student-photos/elsewhere.nisb"}});
 await assert.rejects(()=>inspectNipeProductionZip(args(bad)),
  /NIS_ZIP_OBJECT_PATH_INVALID/);
});
test("correctly encrypted backup from another school is refused on decrypted tenant identity",async()=>{
 const otherSchool=await fixture({alterPayload:p=>{
  p.tables.school_settings[0].tenant_code="OTHER-000002";
 }});
 await assert.rejects(()=>inspectNipeProductionZip(args(otherSchool)),
   /RECOVERY_SCHOOL_IDENTITY_MISMATCH/);
});
test("invalid ciphertext or incorrect encryption key is rejected without identifying records",async()=>{
 const bytes=await fixture();
 await assert.rejects(
  ()=>inspectNipeProductionZip({...args(bytes),secret:"INCORRECT-SYNTHETIC-KEY-WITH-32-CHARS"}),
  /RECOVERY_DECRYPT_AUTHENTICATION_FAILED/);
});
test("ZIP adapter never accesses Neon, Cloudflare or local credential material",()=>{
 const source=readFileSync("scripts/nipe-production-zip-input.mjs","utf8");
 assert.doesNotMatch(source,/https?:\/\/|@neondatabase|fetch\(|wrangler\s+deploy|process\.env|console\.log/);
 assert.match(source,/realRestorationCertified:false/);
 assert.match(source,/productionSystemModified:false/);
});
