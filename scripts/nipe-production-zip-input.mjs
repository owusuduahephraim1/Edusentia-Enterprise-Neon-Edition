/**
 * Production-source NISB2 ZIP ingestion and verification for a future,
 * separately approved isolated restore executor.
 *
 * Reads the real archived encrypted payloads if supplied, but NEVER writes a
 * database, uploads to R2, triggers school workflows or emits school records.
 * The encryption secret must be injected privately by the reviewed recovery
 * runtime, never as a command-line argument or committed source code.
 *
 * Successful output is *archive integrity only*, NOT actual restoration.
 */
import JSZip from "jszip";
import {decryptNisb2,validateManifest,verifyPortableArchive,RecoveryGuardError}
  from "./nipe-isolated-recovery-contract.mjs";

const MAX_ZIP_BYTES=524288000;
const MAX_ZIP_FILES=20004;
const MAX_ZIP_DECLARED_UNCOMPRESSED_BYTES=1024*1024*1024;
const MAX_ZIP_ENTRY_BYTES=524288000;
const MAX_ENCRYPTED_MANIFEST_BYTES=10*1024*1024;
const NIS_CODE="NIS-000001";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refuse(code){throw new RecoveryGuardError(code);}
function safeJson(raw,code){
 try{return JSON.parse(raw);}
 catch{refuse(code);}
}
function safeRelPath(path){
 if(typeof path!=="string"||path.length>1024||!path||
   path.startsWith("/")||path.includes("\\")||path.includes("\0")||
   /^[a-z]:/i.test(path)||path.split("/").some(x=>!x||x==="."||x==="..")||
   /[\u0000-\u001f]/.test(path))
   refuse("NIS_ZIP_PATH_INVALID");
 return path;
}
function exactZipFile(zip,path){
 safeRelPath(path);
 const entry=zip.file(path);
 if(!entry||entry.dir||entry.name!==path)refuse("NIS_ZIP_ENTRY_MISSING");
 return entry;
}
export async function inspectNipeProductionZip({
 zipBytes,secret,expectedBackupId,expectedDatasetNames=[],expectedTenantCode=NIS_CODE
}){
 if(!(zipBytes instanceof Uint8Array)||zipBytes.length<50||zipBytes.length>MAX_ZIP_BYTES)
  refuse("NIS_ZIP_SIZE_INVALID");
 if(typeof secret!=="string"||secret.length<32)
  refuse("NIS_ZIP_KEY_UNAVAILABLE");
 if(typeof expectedBackupId!=="string"||!UUID.test(expectedBackupId)||
   expectedTenantCode!==NIS_CODE)
  refuse("NIS_ZIP_SOURCE_IDENTITY_INVALID");
 if(!Array.isArray(expectedDatasetNames)||expectedDatasetNames.some(
    x=>typeof x!=="string"||!/^[a-z][a-z0-9_]{1,80}$/.test(x))||
   new Set(expectedDatasetNames).size!==expectedDatasetNames.length)
  refuse("NIS_ZIP_EXPECTED_DATASETS_INVALID");

 let zip;
 // Do not eagerly inflate every untrusted entry during ZIP CRC inspection;
 // AES-GCM authentication and per-object SHA-256 check original contents.
 try{zip=await JSZip.loadAsync(zipBytes,{checkCRC32:false,createFolders:false});}
 catch{refuse("NIS_ZIP_INVALID_OR_CORRUPT");}

 const entries=Object.values(zip.files).filter(x=>!x.dir);
 if(entries.length<3||entries.length>MAX_ZIP_FILES)
  refuse("NIS_ZIP_ENTRY_COUNT_INVALID");
 let declaredUncompressedBytes=0;
 for(const entry of entries){
  safeRelPath(entry.name);
  if(entry.unsafeOriginalName&&entry.unsafeOriginalName!==entry.name)
   refuse("NIS_ZIP_REWRITTEN_PATH_REFUSED");
  const uncompressed=Number(entry._data?.uncompressedSize);
  if(!Number.isSafeInteger(uncompressed)||uncompressed<0||
    uncompressed>MAX_ZIP_ENTRY_BYTES)
   refuse("NIS_ZIP_ENTRY_SIZE_INVALID");
  declaredUncompressedBytes+=uncompressed;
  if(declaredUncompressedBytes>MAX_ZIP_DECLARED_UNCOMPRESSED_BYTES)
   refuse("NIS_ZIP_DECLARED_UNCOMPRESSED_LIMIT");
 }
 const index=safeJson(await exactZipFile(zip,"index.json").async("string"),
  "NIS_ZIP_INDEX_INVALID");
 if(!index||index.backup_id!==expectedBackupId||index.encrypted!==true)
  refuse("NIS_ZIP_INDEX_IDENTITY_MISMATCH");
 const manifestCipher=new Uint8Array(
  await exactZipFile(zip,"manifest.json.nisb").async("uint8array"));
 if(manifestCipher.length>MAX_ENCRYPTED_MANIFEST_BYTES)
  refuse("NIS_ZIP_MANIFEST_TOO_LARGE");
 const manifestPlain=await decryptNisb2(manifestCipher,secret);
 if(manifestPlain.length>MAX_ENCRYPTED_MANIFEST_BYTES)
  refuse("NIS_ZIP_MANIFEST_TOO_LARGE");
 const manifest=safeJson(new TextDecoder("utf-8",{fatal:true}).decode(manifestPlain),
  "NIS_ZIP_MANIFEST_INVALID");
 validateManifest(manifest,{expectedBackupId});

 const dbPath="full/"+manifest.backup_key+"/database/database.json.gz.nisb";
 if(index.backup_key!==manifest.backup_key||
    index.manifest_path!=="full/"+manifest.backup_key+"/manifest.json.nisb"||
    index.database_path!==dbPath||
    manifest.database.path!==dbPath)
   refuse("NIS_ZIP_MANIFEST_INDEX_MISMATCH");

 const originalExpected=new Set(["index.json","manifest.json.nisb","database/database.json.gz.nisb"]);
 for(const obj of manifest.storage.objects){
   if(typeof obj.source_bucket!=="string"||typeof obj.source_path!=="string")
     refuse("NIS_ZIP_OBJECT_PATH_INVALID");
   // Same segment-wise encoded path formula as the production backup writer.
   const rel="storage/"+obj.source_bucket+"/"+
     obj.source_path.split("/").map(encodeURIComponent).join("/")+".nisb";
   safeRelPath(rel);
   if(obj.backup_path!=="full/"+manifest.backup_key+"/"+rel)
     refuse("NIS_ZIP_OBJECT_PATH_INVALID");
   if(originalExpected.has(rel))refuse("NIS_ZIP_OBJECT_DUPLICATE");
   originalExpected.add(rel);
 }
 const seenNames=new Set(entries.map(e=>e.name));
 if(seenNames.size!==entries.length||seenNames.size!==originalExpected.size||
    [...originalExpected].some(name=>!seenNames.has(name)))
   refuse("NIS_ZIP_INVENTORY_MISMATCH");

 if(!manifest.database.row_counts||
   Object.prototype.hasOwnProperty.call(manifest.database.row_counts,"auth_users")!==true)
   refuse("NIS_ZIP_AUTH_INVENTORY_MISSING");
 if(expectedDatasetNames.length>0){
  const actual=Object.keys(manifest.database.row_counts).filter(x=>x!=="auth_users").sort();
  const expected=[...expectedDatasetNames].sort();
  if(actual.length!==expected.length||
    actual.some((name,i)=>name!==expected[i]))
    refuse("NIS_ZIP_DATASET_SCOPE_MISMATCH");
 }
 const checked=await verifyPortableArchive({
  encryptedManifest:manifestCipher,
  encryptedDatabase:new Uint8Array(
    await exactZipFile(zip,"database/database.json.gz.nisb").async("uint8array")),
  loadEncryptedObject:async path=>{
   const rel=path.slice(("full/"+manifest.backup_key+"/").length);
   return new Uint8Array(await exactZipFile(zip,rel).async("uint8array"));
  },
  secret,expectedBackupId,expectedSchoolTenantCode:expectedTenantCode
 });

 // Deliberately no objects, metadata, school names or credential material.
 return {
  status:"NIS_ARCHIVE_INTEGRITY_VERIFIED_PROVENANCE_PENDING",
  productionSourceIndependentlyAttested:false,
  tenantCode:expectedTenantCode,
  backupId:expectedBackupId,
  zipEntriesVerified:entries.length,
  tableInventoriesVerified:checked.declaredTables,
  rowCountsVerified:checked.declaredRows,
  r2EncryptedObjectsVerified:checked.storageObjectsVerified,
  r2OriginalBytesVerified:checked.decryptedStorageBytesVerified,
  schemaVersion:manifest.schema_version,
  actualDatabaseRestorePerformed:false,
  actualR2RestorePerformed:false,
  realRestorationCertified:false,
  productionSystemModified:false
 };
}
