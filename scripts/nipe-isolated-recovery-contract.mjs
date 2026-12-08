/**
 * Nipe isolated recovery, SAFE CONTRACT AND SYNTHETIC TEST HARNESS ONLY.
 *
 * No Cloudflare/Neon network access, no production writes, and no key export.
 * Actual decryption of Nipe data must occur in a separately reviewed,
 * encrypted-key-holding, approved nonproduction recovery executor.
 */
import {webcrypto,createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';

export const SOURCE=Object.freeze({
  project:'calm-grass-25059501',
  branch:'br-billowing-sun-b5jctvmk',
  database:'edusentia_nis_000001',
  host:'ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech',
  backupId:'ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96'
});
export const CLEANROOM=Object.freeze({
  project:'damp-bird-25634962',
  branch:'br-withered-mode-bezu6i5q',
  database:'edusentia_nipe_disaster_recovery_20261207',
  host:'ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech'
});
export const FORMAT=2;
const MAGIC='NISB2';
const MAX_MANIFEST_BYTES=10*1024*1024;
const MAX_DB_GZIP_BYTES=512*1024*1024;
const MAX_DB_JSON_BYTES=1024*1024*1024;
const MAX_STORAGE_OBJECTS=20_000;
const HEX64=/^[a-f0-9]{64}$/i;
const text=new TextEncoder();

export class RecoveryGuardError extends Error{
  constructor(code){super(code);this.name='RecoveryGuardError';this.code=code;}
}
function refuse(code){throw new RecoveryGuardError(code);}
export function assertSourceAndTarget({source=SOURCE,target=CLEANROOM}={}){
  for(const key of ['project','branch','database','host']){
    if(source[key]!==SOURCE[key]||target[key]!==CLEANROOM[key])
      refuse('RECOVERY_IDENTITY_MISMATCH');
  }
  if(source.project===target.project||source.branch===target.branch||
     source.database===target.database||source.host===target.host)
    refuse('RECOVERY_NOT_ISOLATED');
  return true;
}
export function assertCleanroomEmpty({database=CLEANROOM.database,userTableCount,branchProtected}){
  if(database!==CLEANROOM.database||branchProtected!==true||
    !Number.isSafeInteger(userTableCount)||userTableCount!==0)
    refuse('RECOVERY_TARGET_NOT_CLEAN');
  return true;
}
export function validateRecoveryConnection(raw){
  if(typeof raw!=='string'||raw.length<30)refuse('RECOVERY_CONNECTION_UNAVAILABLE');
  let url;
  try{url=new URL(raw);}catch{refuse('RECOVERY_CONNECTION_INVALID');}
  if(!['postgresql:','postgres:'].includes(url.protocol)||
     url.hostname!==CLEANROOM.host||url.port&&url.port!=='5432'||
     decodeURIComponent(url.pathname)!=='/'+CLEANROOM.database||
     !url.username||!url.password||url.searchParams.get('sslmode')!=='require'||
     [...url.searchParams.keys()].some(k=>k!=='sslmode'&&k!=='channel_binding'))
    refuse('RECOVERY_CONNECTION_SCOPE_REFUSED');
  if(url.searchParams.has('channel_binding')&&url.searchParams.get('channel_binding')!=='require')
    refuse('RECOVERY_CONNECTION_SCOPE_REFUSED');
  if(raw.includes(SOURCE.host)||raw.includes(SOURCE.database))
    refuse('RECOVERY_PRODUCTION_CONNECTION_REFUSED');
  // Never return, print, or serialize the password to a CI log.
  return {host:url.hostname,database:CLEANROOM.database,identity_verified:true};
}
function bytes(value,code='RECOVERY_CIPHERTEXT_INVALID'){
  if(!(value instanceof Uint8Array)||value.length<1)refuse(code);
  return value;
}
export function sha256Hex(value){
  return createHash('sha256').update(value).digest('hex');
}
export async function encryptFixture(value,secret){
  // Only synthetic test fixtures may call this helper. No production key in CI.
  if(typeof secret!=='string'||secret.length<32)refuse('RECOVERY_KEY_UNAVAILABLE');
  const derived=createHash('sha256').update(text.encode(secret)).digest();
  const key=await webcrypto.subtle.importKey('raw',derived,'AES-GCM',false,['encrypt']);
  const iv=webcrypto.getRandomValues(new Uint8Array(12));
  const plain=bytes(value);
  const result=new Uint8Array(await webcrypto.subtle.encrypt(
    {name:'AES-GCM',iv},key,plain
  ));
  return Buffer.concat([Buffer.from(MAGIC),Buffer.from(iv),Buffer.from(result)]);
}
export async function decryptNisb2(value,secret){
  const input=bytes(value);
  if(input.length<34||Buffer.from(input.subarray(0,5)).toString('ascii')!==MAGIC)
    refuse('RECOVERY_NISB2_FORMAT_INVALID');
  if(typeof secret!=='string'||secret.length<32)refuse('RECOVERY_KEY_UNAVAILABLE');
  const digest=createHash('sha256').update(text.encode(secret)).digest();
  const key=await webcrypto.subtle.importKey('raw',digest,'AES-GCM',false,['decrypt']);
  try{
    return new Uint8Array(await webcrypto.subtle.decrypt({
      name:'AES-GCM',iv:input.subarray(5,17)
    },key,input.subarray(17)));
  }catch{refuse('RECOVERY_DECRYPT_AUTHENTICATION_FAILED');}
}
function parseJson(data){
 try{return JSON.parse(Buffer.from(data).toString('utf8'));}
 catch{refuse('RECOVERY_JSON_INVALID');}
}
function cleanRelativePath(p){
 if(typeof p!=='string'||!p.length||p.length>1024||p.startsWith('/')||
    p.includes('\\')||p.includes('\0')||
    p.split('/').some(s=>!s||s==='.'||s==='..')||
    /^[A-Za-z]:/.test(p))refuse('RECOVERY_PATH_INVALID');
 return p;
}
export function validateManifest(manifest,{expectedBackupId=SOURCE.backupId}={}){
 if(!manifest||typeof manifest!=='object'||Array.isArray(manifest)||
    manifest.format_version!==FORMAT||
    manifest.backup_id!==expectedBackupId||
    typeof manifest.backup_key!=='string'||!manifest.backup_key.length||
    manifest.schema_version!=='7.4.0'||
    manifest.encryption?.algorithm!=='AES-256-GCM')
   refuse('RECOVERY_MANIFEST_IDENTITY_MISMATCH');
 if(!manifest.database||!HEX64.test(String(manifest.database.checksum||''))||
    !manifest.database.row_counts||typeof manifest.database.row_counts!=='object'||
    !Array.isArray(manifest.storage?.objects)||
    manifest.storage.objects.length>MAX_STORAGE_OBJECTS)
   refuse('RECOVERY_MANIFEST_INCOMPLETE');
 const counts=manifest.database.row_counts;
 for(const [name,count] of Object.entries(counts)){
  if(!/^[a-z][a-z0-9_]{1,80}$/.test(name)||
     !Number.isSafeInteger(count)||count<0)
   refuse('RECOVERY_ROW_COUNT_INVALID');
 }
 const prefix='full/'+manifest.backup_key+'/storage/';
 const seen=new Set(),storageCounts={};
 for(const obj of manifest.storage.objects){
  if(!obj||typeof obj!=='object'||
     !/^[a-z][a-z0-9-]{1,60}$/.test(obj.source_bucket||'')||
     !HEX64.test(String(obj.checksum||''))||
     !Number.isSafeInteger(obj.original_size)||obj.original_size<0||
     typeof obj.backup_path!=='string'||!obj.backup_path.startsWith(prefix))
   refuse('RECOVERY_STORAGE_INVENTORY_INVALID');
  const rel=cleanRelativePath(obj.source_path);
  cleanRelativePath(obj.backup_path);
  const expectedPrefix=prefix+obj.source_bucket+'/';
  if(!obj.backup_path.startsWith(expectedPrefix)||!rel)
   refuse('RECOVERY_STORAGE_INVENTORY_INVALID');
  const unique=obj.source_bucket+'/'+rel;
  if(seen.has(unique))refuse('RECOVERY_STORAGE_DUPLICATE');
  seen.add(unique);
  storageCounts[obj.source_bucket]=(storageCounts[obj.source_bucket]||0)+1;
 }
 if(manifest.storage.object_counts&&
    Object.entries(manifest.storage.object_counts).some(([bucket,count])=>
      !Number.isSafeInteger(count)||count<0||(storageCounts[bucket]||0)!==count))
  refuse('RECOVERY_STORAGE_COUNT_MISMATCH');
 if(!Array.isArray(manifest.storage.buckets))
  refuse('RECOVERY_STORAGE_INVENTORY_INVALID');
 return {storageObjectCount:seen.size,declaredRowTables:Object.keys(counts).length};
}
export async function verifyPortableArchive({
 encryptedManifest,encryptedDatabase,loadEncryptedObject,secret,
 expectedBackupId=SOURCE.backupId,expectedSchoolTenantCode=null
}){
 if(typeof loadEncryptedObject!=='function')
  refuse('RECOVERY_OBJECT_READER_REQUIRED');
 const manifestPlain=await decryptNisb2(encryptedManifest,secret);
 if(manifestPlain.length>MAX_MANIFEST_BYTES)refuse('RECOVERY_MANIFEST_TOO_LARGE');
 const manifest=parseJson(manifestPlain);
 const inventory=validateManifest(manifest,{expectedBackupId});
 if(encryptedDatabase.length>MAX_DB_GZIP_BYTES)
  refuse('RECOVERY_DATABASE_TOO_LARGE');
 const gz=await decryptNisb2(encryptedDatabase,secret);
 if(gz.length>MAX_DB_GZIP_BYTES)refuse('RECOVERY_DATABASE_TOO_LARGE');
 let databaseBytes;
 try{databaseBytes=gunzipSync(gz,{maxOutputLength:MAX_DB_JSON_BYTES});}
 catch{refuse('RECOVERY_DATABASE_GZIP_INVALID');}
 if(sha256Hex(databaseBytes)!==manifest.database.checksum)
  refuse('RECOVERY_DATABASE_CHECKSUM_MISMATCH');
 const payload=parseJson(databaseBytes);
 if(payload?.metadata?.backup_id!==expectedBackupId||
    payload.metadata.backup_key!==manifest.backup_key||
    !payload.tables||typeof payload.tables!=='object'||!Array.isArray(payload.auth_users))
  refuse('RECOVERY_DATABASE_IDENTITY_MISMATCH');
 if(expectedSchoolTenantCode!==null){
  const settings=payload.tables?.school_settings;
  if(!Array.isArray(settings)||settings.length!==1||
     String(settings[0]?.tenant_code||"").toUpperCase()!==expectedSchoolTenantCode)
   refuse("RECOVERY_SCHOOL_IDENTITY_MISMATCH");
 }
 let records=0;
 for(const [table,expected] of Object.entries(manifest.database.row_counts)){
  const rows=table==='auth_users'?payload.auth_users:payload.tables[table];
  if(!Array.isArray(rows)||rows.length!==expected)
   refuse('RECOVERY_ROW_COUNT_MISMATCH');
  records+=expected;
 }
 let checkedObjects=0,verifiedOriginalBytes=0;
 for(const obj of manifest.storage.objects){
  const cipher=await loadEncryptedObject(obj.backup_path);
  const original=await decryptNisb2(bytes(cipher),secret);
  if(original.length!==obj.original_size||sha256Hex(original)!==obj.checksum)
   refuse('RECOVERY_STORAGE_CHECKSUM_MISMATCH');
  checkedObjects++;verifiedOriginalBytes+=original.length;
 }
 // Return ONLY opaque IDs and aggregate counts. Never log data or identity rows.
 return {
  verification:'SYNTHETIC_OR_PRIVATE_ARCHIVE_VERIFIED',
  backupId:expectedBackupId,
  declaredTables:inventory.declaredRowTables,
  declaredRows:records,
  storageObjectsVerified:checkedObjects,
  decryptedStorageBytesVerified:verifiedOriginalBytes,
  restoredIntoNeon:false,
  productionDatabaseTouched:false,
  keyExported:false
 };
}
