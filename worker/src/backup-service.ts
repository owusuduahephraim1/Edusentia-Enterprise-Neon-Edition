import { schoolAccessForTenantId } from "./school-access";
// Backup scheduling release: manual backup for all licensed schools; weekly/monthly automation for eligible plans. Production runtime repair verified for stable encryption secrets and resilient maintenance reads.
// Backup interruption recovery: stale processing rows are reconciled before a new one-click backup.
// Backup metadata writes are batched so manual backup stays within Free-plan external subrequest limits.
import type { Env, SessionContext } from "./types";
import { tenantDb, type TenantSql } from "./tenant-db";
import { db, tenantTx } from "./db";

const SCHEMA_VERSION="7.4.0";
const FORMAT_VERSION=2;
const BACKUP_BUCKET="system-backups";
const SOURCE_BUCKETS=[
  "student-photos","staff-photos","school-branding","report-pdfs",
  "headteacher-signatures","principal-signatures","report-card-templates","certificate-pdfs","certificate-templates"
] as const;
const TABLES=[
  "school_settings","id_card_settings","id_card_deletion_tombstones","profiles","teachers","headteachers",
  "academic_years","terms","classes","subjects","class_subjects","class_timetable_entries","school_prospectuses",
  "school_prospectus_sections","school_prospectus_items","school_prospectus_revisions","user_class_access","students",
  "student_guardians","guardian_links","enrollments","student_id_cards","id_card_events","staff_id_cards",
  "staff_id_card_events","class_attendance_registers","student_attendance_entries","grading_scales","assessment_schemes",
  "assessment_components","student_reports","subject_scores","subject_results","assessment_score_entries",
  "emergency_academic_delegations","emergency_academic_delegation_events","academic_period_controls",
  "report_correction_requests","report_correction_events","student_lifecycle_events","transcript_issuances",
  "data_retention_policies","privacy_requests","security_events","security_verification_runs","recovery_test_runs",
  "certificate_templates","teacher_award_categories","certificate_batches","certificates","certificate_events",
  "report_workflow_events","report_revisions","report_publications","report_card_templates",
  "notifications","notification_outbox","import_batches","import_errors","audit_log",
  "audit_log_archives","audit_log_archive_entries","client_error_events","system_maintenance_log"
] as const;
const DATABASE_BATCH_SIZE=12;

type BackupRow={
  id:string;backup_key:string;status:string;manifest_path:string;database_path:string;storage_path:string;
  checksum:string;backup_type:string;created_at?:string;verification_status?:string;
};
type StoredObject={
  source_bucket:string;source_path:string;backup_path:string;content_type:string;
  original_size:number;encrypted_size:number;checksum:string;
};
type PendingBackupObject={
  record_inventory:boolean;
  r2_key:string;r2_name:string;r2_content_type:string;r2_size:number;
  source_bucket?:string;source_path?:string;backup_path?:string;content_type?:string;
  original_size?:number;encrypted_size?:number;checksum?:string;
};
const OBJECT_METADATA_BATCH_SIZE=200;
type BackupManifest={
  format_version:number;schema_version:string;backup_id:string;backup_key:string;generated_at:string;
  encryption:{algorithm:string;key_hint:string;payload_format:string};
  database:{path:string;checksum:string;row_counts:Record<string,number>;compressed_size:number;encrypted_size:number};
  storage:{buckets:string[];object_counts:Record<string,number>;total_bytes:number;objects:StoredObject[]};
  auth_users:{count:number;password_hashes_included:boolean;note:string};
  /** Declares archive scope, never a completed physical restoration. */
  recovery_scope?:{
    kind:"portable_core_subset";exported_table_count:number;
    full_school_recoverable:false;physical_restore_tested:false;
    finance_schema_included:false;
  };
};

const enc=new TextEncoder(),dec=new TextDecoder();
function ownedBuffer(bytes:Uint8Array):ArrayBuffer{const copy=new Uint8Array(bytes.byteLength);copy.set(bytes);return copy.buffer;}

function fail(message:string,code="backup_failed",status=400):never{
  throw Object.assign(new Error(message),{code,status});
}
function asArray<T=any>(value:unknown):T[]{return Array.isArray(value)?value as T[]:[];}
function r2Key(tenantId:string,bucket:string,path:string){
  const clean=String(path||"").replace(/^\/+/, "");
  if(!clean||clean.includes("\0")||clean.includes("\\")||clean.split("/").some(x=>x==="."||x===".."))fail("Invalid storage path","invalid_storage_path",400);
  return `tenants/${tenantId}/${bucket}/${clean}`;
}
function backupR2Key(tenantId:string,path:string){return r2Key(tenantId,BACKUP_BUCKET,path);}
function encodedPath(path:string){return path.split("/").map(s=>encodeURIComponent(s)).join("/");}
function contentTypeOf(obj:R2ObjectBody){return String(obj.httpMetadata?.contentType||"application/octet-stream");}

async function sha256Bytes(bytes:Uint8Array){
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",ownedBuffer(bytes)));
  return Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("");
}
async function encryptionMaterial(env:Env){
  const configured=String(env.BACKUP_ENCRYPTION_KEY||"");
  const source=configured||(env.TURNSTILE_TEST_MODE==="true"?`edusentia:parity-backup:v1:${env.SESSION_PEPPER}`:"");
  if(source.length<32)fail("BACKUP_ENCRYPTION_KEY must contain at least 32 characters","backup_encryption_unavailable",503);
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(source)));
  const key=await crypto.subtle.importKey("raw",ownedBuffer(digest),{name:"AES-GCM"},false,["encrypt","decrypt"]);
  return {key,hint:(await sha256Bytes(digest)).slice(0,16)};
}
async function encryptPayload(bytes:Uint8Array,key:CryptoKey){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,ownedBuffer(bytes)));
  const magic=enc.encode("NISB2"),out=new Uint8Array(magic.length+iv.length+ciphertext.length);
  out.set(magic);out.set(iv,magic.length);out.set(ciphertext,magic.length+iv.length);return out;
}
async function decryptPayload(bytes:Uint8Array,key:CryptoKey){
  if(dec.decode(bytes.slice(0,5))!=="NISB2")fail("Unsupported encrypted backup payload","backup_format_invalid",422);
  return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:ownedBuffer(bytes.slice(5,17))},key,ownedBuffer(bytes.slice(17))));
}
async function gzip(bytes:Uint8Array){
  return new Uint8Array(await new Response(new Blob([ownedBuffer(bytes)]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
}
async function gunzip(bytes:Uint8Array){
  return new Uint8Array(await new Response(new Blob([ownedBuffer(bytes)]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

async function licence(sql:TenantSql,ctx:SessionContext,feature:string,write:boolean){
  const [snapshotRows,featureRows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.license_snapshot_for_role('system_admin') result`,
    txn`select public.license_feature_enabled(${feature}) enabled`
  ]);
  const snapshot=(snapshotRows[0] as any)?.result||{};
  const allowed=write?snapshot.write_allowed===true:snapshot.read_allowed===true;
  if(!allowed)fail(String(snapshot.warning||"The current licence does not permit this backup operation"),"licence_restricted",403);
  if((featureRows[0] as any)?.enabled!==true)fail(`Licence feature not included: ${feature}`,"licence_feature_not_included",403);
}

type BackupReadRequest={table:string;offset:number;limit:number};

async function readTable(sql:TenantSql,ctx:SessionContext,table:string){
  const rows:any[]=[];
  for(let offset=0;;offset+=1000){
    const [pageRows]=await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.backup_worker_read_table(${table},${offset},1000) rows`
    ]);
    const page=asArray((pageRows[0] as any)?.rows);
    rows.push(...page);
    if(page.length<1000)break;
    if(offset>=1_000_000)fail(`Backup table ${table} exceeded the safe maintenance read limit`,"backup_row_limit",413);
  }
  return rows;
}

async function readBatch(sql:TenantSql,ctx:SessionContext,backupId:string,requests:BackupReadRequest[]){
  const [pageRows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_read_batch(${backupId}::uuid,${JSON.stringify(requests)}::jsonb) rows`
  ]);
  const result=(pageRows[0] as any)?.rows;
  return result&&typeof result==="object"&&!Array.isArray(result)?result as Record<string,unknown[]>:{};
}

async function buildDatabaseSnapshot(sql:TenantSql,ctx:SessionContext,backup:BackupRow){
  const tables:Record<string,unknown[]>={},rowCounts:Record<string,number>={};
  const pending:BackupReadRequest[]=TABLES.map(table=>({table,offset:0,limit:1000}));

  while(pending.length){
    const requests=pending.splice(0,DATABASE_BATCH_SIZE);
    const batch=await readBatch(sql,ctx,backup.id,requests);
    for(const request of requests){
      const page=asArray(batch[request.table]);
      const accumulated=tables[request.table]||[];
      accumulated.push(...page);
      tables[request.table]=accumulated;
      if(page.length===request.limit){
        const nextOffset=request.offset+request.limit;
        if(nextOffset>1_000_000)fail(`Backup table ${request.table} exceeded the safe export limit`,"backup_row_limit",413);
        pending.push({...request,offset:nextOffset});
      }
    }
  }

  for(const table of TABLES)rowCounts[table]=(tables[table]||[]).length;
  const [authRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_auth_users() users`]);
  const authUsers=asArray((authRows[0] as any)?.users);
  rowCounts.auth_users=authUsers.length;
  const bytes=enc.encode(JSON.stringify({
    metadata:{
      format_version:FORMAT_VERSION,schema_version:SCHEMA_VERSION,backup_id:backup.id,backup_key:backup.backup_key,
      generated_at:new Date().toISOString(),auth_password_hashes_included:false,
      auth_restore_note:"Authentication identities and metadata are included without password hashes. Recreated users must set or reset passwords after disaster recovery."
    },
    tables,auth_users:authUsers
  }));
  return {bytes,checksum:await sha256Bytes(bytes),rowCounts,authUserCount:authUsers.length};
}
async function putBackupObject(env:Env,ctx:SessionContext,path:string,bytes:Uint8Array,type:string):Promise<PendingBackupObject>{
  const key=backupR2Key(ctx.tenantId,path);
  await env.OBJECTS.put(key,bytes,{httpMetadata:{contentType:type}});
  return {
    record_inventory:false,
    r2_key:key,
    r2_name:path.split("/").pop()||"backup-object",
    r2_content_type:type,
    r2_size:bytes.byteLength
  };
}
async function flushBackupObjectBatch(sql:TenantSql,ctx:SessionContext,backupId:string,pending:PendingBackupObject[]){
  if(!pending.length)return;
  const rows=pending.splice(0,pending.length);
  await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_record_object_batch(
      ${backupId}::uuid,${ctx.tenantId}::uuid,${ctx.userId}::uuid,${JSON.stringify(rows)}::jsonb
    ) count`
  ]);
}
async function removeBackupPrefix(env:Env,sql:TenantSql,ctx:SessionContext,prefix:string){
  let cursor:string|undefined;
  const fullPrefix=backupR2Key(ctx.tenantId,prefix.endsWith("/")?prefix:prefix+"/");
  do{
    const listed=await env.OBJECTS.list({prefix:fullPrefix,cursor,limit:400});
    const keys=listed.objects.map(object=>object.key);
    for(const object of listed.objects)await env.OBJECTS.delete(object.key);
    for(let offset=0;offset<keys.length;offset+=500){
      const batch=keys.slice(offset,offset+500);
      if(batch.length)await tenantTx<any[]>(sql,ctx,txn=>[
        txn`select public.backup_worker_mark_r2_deleted_batch(${ctx.tenantId}::uuid,${JSON.stringify(batch)}::jsonb) count`
      ]);
    }
    cursor=listed.truncated?listed.cursor:undefined;
  }while(cursor);
}

/**
 * Every active database-tracked school R2 object must appear in the encrypted
 * backup inventory. The old exporter silently missed whole categories such
 * as principal-signatures. Compare before AND after listing to catch a school
 * storage change during export. These keys are never logged or returned.
 */
async function activeProtectedObjectKeys(sql:TenantSql,ctx:SessionContext){
  const prefix=`tenants/${ctx.tenantId}/`;
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select object_key from storage.object_metadata
         where tenant_id=${ctx.tenantId}::uuid and status='active'
           and object_key like ${prefix+"%"}`
  ]);
  const scopes=new Set<string>(SOURCE_BUCKETS),keys=new Set<string>();
  for(const row of rows){
    const key=String((row as any)?.object_key||"");
    if(!key.startsWith(prefix))continue;
    const relative=key.slice(prefix.length),firstSlash=relative.indexOf("/");
    if(firstSlash<=0||firstSlash===relative.length-1)continue;
    if(scopes.has(relative.slice(0,firstSlash)))keys.add(key);
  }
  return keys;
}
function assertProtectedBackupInventory(expected:Set<string>,actual:Set<string>){
  if(expected.size>actual.size||[...expected].some(key=>!actual.has(key)))
    fail("Active protected R2 inventory is incomplete","backup_protected_inventory_incomplete",409);
}

async function createBackupRecord(sql:TenantSql,ctx:SessionContext,mode:"manual"|"scheduled"|"pre_restore"){
  // Release a processing row whose heartbeat stopped before creating another
  // backup. This keeps one-click backup self-healing after Worker termination.
  await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_reconcile_stale_backups() count`
  ]);
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_create(${ctx.userId}::uuid,${mode}) result`
  ]);
  return (rows[0] as any)?.result as BackupRow;
}

export async function performFullBackup(env:Env,sql:TenantSql,ctx:SessionContext,mode:"manual"|"scheduled"|"pre_restore"="manual"){
  await licence(sql,ctx,mode==="scheduled"?"scheduled_backup":"manual_backup",true);
  if(mode!=="scheduled"&&ctx.assuranceLevel<2)fail("Multi-factor authentication is required for manual backup","mfa_required",403);
  const backup=await createBackupRecord(sql,ctx,mode);
  if(!backup?.id)fail("Backup record could not be created");
  const maxObjects=Math.max(1,Math.min(20000,Number(env.BACKUP_MAX_OBJECTS||5000)));
  const maxBytes=Math.max(1024,Math.min(5*1024*1024*1024,Number(env.BACKUP_MAX_BYTES||536870912)));
  const prefix=`full/${backup.backup_key}`;
  const databasePath=`${prefix}/database/database.json.gz.nisb`,manifestPath=`${prefix}/manifest.json.nisb`,indexPath=`${prefix}/index.json`;
  const storedObjects:StoredObject[]=[],pendingObjects:PendingBackupObject[]=[],objectCounts:Record<string,number>={};let totalBytes=0,discovered=0;
  const queueObject=async(row:PendingBackupObject)=>{
    pendingObjects.push(row);
    if(pendingObjects.length>=OBJECT_METADATA_BATCH_SIZE)await flushBackupObjectBatch(sql,ctx,backup.id,pendingObjects);
  };
  try{
    // Resolve encryption inside the guarded section so a configuration problem
    // is recorded as a failed backup instead of leaving a phantom processing row.
    const material=await encryptionMaterial(env);
    const database=await buildDatabaseSnapshot(sql,ctx,backup);
    const compressed=await gzip(database.bytes),encrypted=await encryptPayload(compressed,material.key);
    await queueObject(await putBackupObject(env,ctx,databasePath,encrypted,"application/octet-stream"));
    const expectedActiveObjects=await activeProtectedObjectKeys(sql,ctx);
    const includedProtectedObjects=new Set<string>();

    for(const bucket of SOURCE_BUCKETS){
      const sourcePrefix=`tenants/${ctx.tenantId}/${bucket}/`;let cursor:string|undefined,count=0;
      do{
        const listed=await env.OBJECTS.list({prefix:sourcePrefix,cursor,limit:1000});
        for(const item of listed.objects){
          discovered++;if(discovered>maxObjects)fail(`Storage object limit exceeded (${maxObjects})`,"backup_object_limit",413);
          const object=await env.OBJECTS.get(item.key);
          if(!object)fail("Protected R2 object disappeared while backing up","backup_object_disappeared",409);
          const bytes=new Uint8Array(await object.arrayBuffer());totalBytes+=bytes.byteLength;
          if(totalBytes>maxBytes)fail(`Storage byte limit exceeded (${maxBytes})`,"backup_byte_limit",413);
          const sourcePath=item.key.slice(sourcePrefix.length),checksum=await sha256Bytes(bytes),sealed=await encryptPayload(bytes,material.key);
          const backupPath=`${prefix}/storage/${bucket}/${encodedPath(sourcePath)}.nisb`;
          const metadata=await putBackupObject(env,ctx,backupPath,sealed,"application/octet-stream");
          const row:StoredObject={source_bucket:bucket,source_path:sourcePath,backup_path:backupPath,content_type:contentTypeOf(object),original_size:bytes.byteLength,encrypted_size:sealed.byteLength,checksum};
          storedObjects.push(row);count++;
          includedProtectedObjects.add(item.key);
          await queueObject({...metadata,record_inventory:true,...row});
        }
        cursor=listed.truncated?listed.cursor:undefined;
      }while(cursor);
      objectCounts[bucket]=count;
    }
    assertProtectedBackupInventory(expectedActiveObjects,includedProtectedObjects);
    const activeAfterExport=await activeProtectedObjectKeys(sql,ctx);
    if(activeAfterExport.size!==expectedActiveObjects.size||
       [...activeAfterExport].some(key=>!expectedActiveObjects.has(key)))
      fail("Protected school R2 metadata changed during backup","backup_storage_changed_during_export",409);

    const generatedAt=new Date().toISOString();
    const manifest:BackupManifest={
      format_version:FORMAT_VERSION,schema_version:SCHEMA_VERSION,backup_id:backup.id,backup_key:backup.backup_key,generated_at:generatedAt,
      encryption:{algorithm:"AES-256-GCM",key_hint:material.hint,payload_format:"NISB2 + 12-byte IV + ciphertext/tag"},
      database:{path:databasePath,checksum:database.checksum,row_counts:database.rowCounts,compressed_size:compressed.byteLength,encrypted_size:encrypted.byteLength},
      storage:{buckets:[...SOURCE_BUCKETS],object_counts:objectCounts,total_bytes:totalBytes,objects:storedObjects},
      auth_users:{count:database.authUserCount,password_hashes_included:false,note:"Neon identity metadata is exported; password hashes are intentionally excluded from portable tenant backups."},
      recovery_scope:{
        kind:"portable_core_subset",
        exported_table_count:TABLES.length,
        full_school_recoverable:false,
        physical_restore_tested:false,
        finance_schema_included:false
      }
    };
    const sealedManifest=await encryptPayload(enc.encode(JSON.stringify(manifest)),material.key);
    await queueObject(await putBackupObject(env,ctx,manifestPath,sealedManifest,"application/octet-stream"));
    const index=enc.encode(JSON.stringify({
      format_version:FORMAT_VERSION,schema_version:SCHEMA_VERSION,backup_id:backup.id,backup_key:backup.backup_key,
      generated_at:generatedAt,encrypted:true,algorithm:"AES-256-GCM",key_hint:material.hint,
      manifest_path:manifestPath,database_path:databasePath,storage_object_counts:objectCounts,storage_bytes:totalBytes
    },null,2));
    await queueObject(await putBackupObject(env,ctx,indexPath,index,"application/json"));
    await flushBackupObjectBatch(sql,ctx,backup.id,pendingObjects);
    const [completedRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_complete(
      ${backup.id}::uuid,${indexPath},${database.checksum},${JSON.stringify(database.rowCounts)}::jsonb,
      ${manifestPath},${databasePath},${JSON.stringify(objectCounts)}::jsonb,${totalBytes}::bigint,${material.hint}
    ) result`]);
    return (completedRows[0] as any)?.result||{...backup,status:"completed"};
  }catch(e:any){
    const message=String(e?.message||e);
    // Persist failure state before best-effort R2 cleanup so an interrupted
    // cleanup cannot leave the tenant blocked behind a phantom processing job.
    await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_fail(${backup.id}::uuid,${message})`]).catch(()=>undefined);
    await removeBackupPrefix(env,sql,ctx,prefix).catch(()=>undefined);
    throw e;
  }
}

async function getBackup(sql:TenantSql,ctx:SessionContext,id:string|null){
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_get(${id}::uuid) result`
  ]);
  return ((rows[0] as any)?.result||null) as BackupRow|null;
}
async function getInventory(sql:TenantSql,ctx:SessionContext,id:string){
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_inventory(${id}::uuid) result`
  ]);
  return asArray<StoredObject>((rows[0] as any)?.result);
}
async function readBackupBytes(env:Env,ctx:SessionContext,path:string){
  const object=await env.OBJECTS.get(backupR2Key(ctx.tenantId,path));
  if(!object)fail(`Backup object not found: ${path}`,"backup_object_missing",404);
  return new Uint8Array(await object.arrayBuffer());
}

export async function verifyBackup(env:Env,sql:TenantSql,ctx:SessionContext,id:string|null){
  await licence(sql,ctx,"manual_backup",false);
  if(ctx.assuranceLevel<2)fail("Multi-factor authentication is required for backup verification","mfa_required",403);
  const backup=await getBackup(sql,ctx,id);if(!backup||backup.status!=="completed"||backup.backup_type!=="full")fail("Completed full backup not found","backup_not_found",404);
  await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_set_verification(${backup.id}::uuid,'not_tested','Verification started')`]);
  try{
    const material=await encryptionMaterial(env);
    const manifest=JSON.parse(dec.decode(await decryptPayload(await readBackupBytes(env,ctx,backup.manifest_path),material.key))) as BackupManifest;
    if(manifest.format_version!==FORMAT_VERSION||manifest.backup_id!==backup.id||manifest.backup_key!==backup.backup_key)fail("Backup manifest identity is invalid","backup_manifest_invalid",422);
    const databaseBytes=await gunzip(await decryptPayload(await readBackupBytes(env,ctx,manifest.database.path),material.key));
    if(await sha256Bytes(databaseBytes)!==manifest.database.checksum)fail("Database checksum verification failed","backup_checksum_failed",422);
    const payload=JSON.parse(dec.decode(databaseBytes)) as any;
    let checkedRows=0,checkedTables=0;
    for(const [table,declared] of Object.entries(manifest.database.row_counts||{})){
      const rows=table==="auth_users"?payload.auth_users:payload.tables?.[table];
      if(!Array.isArray(rows)||rows.length!==Number(declared))fail(`Database row count verification failed for ${table}`,"backup_row_count_failed",422);
      checkedRows+=rows.length;checkedTables++;
    }
    const inventory=await getInventory(sql,ctx,backup.id);let checkedBytes=0;
    if(inventory.length!==manifest.storage.objects.length)fail("Backup object inventory count mismatch","backup_inventory_failed",422);
    // Bound both concurrent R2 reads and decrypted bytes in flight. Sequential
    // checks of many small files can exceed an HTTP request's useful lifetime;
    // large objects must still run alone to protect Worker memory headroom.
    const MAX_CONCURRENT_CHECKS=4,MAX_BATCH_ENCRYPTED_BYTES=12*1024*1024;
    for(let offset=0;offset<inventory.length;){
      const batch:StoredObject[]=[];let batchBytes=0;
      while(offset<inventory.length&&batch.length<MAX_CONCURRENT_CHECKS){
        const item=inventory[offset];
        const size=Math.max(0,Number(item.encrypted_size||item.original_size||0));
        if(batch.length&&batchBytes+size>MAX_BATCH_ENCRYPTED_BYTES)break;
        batch.push(item);batchBytes+=size;offset++;
      }
      const verifiedBytes=await Promise.all(batch.map(async item=>{
        const original=await decryptPayload(await readBackupBytes(env,ctx,item.backup_path),material.key);
        if(original.byteLength!==Number(item.original_size)||await sha256Bytes(original)!==item.checksum)
          fail(`Storage checksum failed for ${item.source_bucket}/${item.source_path}`,"backup_storage_checksum_failed",422);
        return original.byteLength;
      }));
      checkedBytes+=verifiedBytes.reduce((total,bytes)=>total+bytes,0);
    }
    const notes=`Verification passed: ${checkedTables} table inventories, ${checkedRows} rows and ${inventory.length} R2 objects decrypted and checksum-verified.`;
    await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_set_verification(${backup.id}::uuid,'passed',${notes})`]);
    return {status:"passed",backup_id:backup.id,checked_tables:checkedTables,checked_rows:checkedRows,checked_objects:inventory.length,checked_bytes:checkedBytes};
  }catch(e:any){
    await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_set_verification(${backup.id}::uuid,'failed',${String(e?.message||e).slice(0,3900)})`]).catch(()=>undefined);
    throw e;
  }
}

function b64url(bytes:Uint8Array){let s="";for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");}
function unb64url(value:string){const n=value.replaceAll("-","+").replaceAll("_","/")+"=".repeat((4-value.length%4)%4);const s=atob(n);return Uint8Array.from(s,c=>c.charCodeAt(0));}
async function transferKey(env:Env){return crypto.subtle.importKey("raw",enc.encode(String(env.BACKUP_SIGNING_SECRET||env.SESSION_PEPPER)),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);}
async function signTransfer(env:Env,payload:Record<string,unknown>){
  const body=b64url(enc.encode(JSON.stringify(payload))),sig=b64url(new Uint8Array(await crypto.subtle.sign("HMAC",await transferKey(env),enc.encode(body))));
  return `${body}.${sig}`;
}
async function verifyTransfer(env:Env,token:string){
  const [body,sig]=String(token||"").split(".");if(!body||!sig)return null;
  const ok=await crypto.subtle.verify("HMAC",await transferKey(env),ownedBuffer(unb64url(sig)),enc.encode(body));if(!ok)return null;
  const payload=JSON.parse(dec.decode(unb64url(body))) as any;
  if(!payload?.exp||Date.now()>Number(payload.exp)*1000)return null;
  return payload;
}

export async function handleBackupTransfer(request:Request,env:Env){
  const url=new URL(request.url);if(url.pathname!=="/api/backup/transfer")return null;
  const token=url.searchParams.get("token")||"",payload=await verifyTransfer(env,token);
  if(!payload||payload.op!=="download")return new Response("Invalid or expired backup transfer",{status:403,headers:{"cache-control":"no-store"}});
  if(env.SCHOOL_ACCESS_GATE_ENABLED==="true"){
    const access=await schoolAccessForTenantId(env,String(payload.tenantId||""));
    if(access.mode!=="full")return new Response("School access restricted",{status:403,headers:{"cache-control":"no-store"}});
  }
  if(request.method!=="GET")return new Response("Method not allowed",{status:405});
  const key=String(payload.key||"");
  if(!key.startsWith(`tenants/${payload.tenantId}/system-backups/full/`))return new Response("Invalid backup scope",{status:403});
  const object=await env.OBJECTS.get(key);if(!object)return new Response("Not found",{status:404});
  const h=new Headers();object.writeHttpMetadata(h);h.set("cache-control","private, no-store");h.set("x-content-type-options","nosniff");
  return new Response(object.body,{headers:h});
}

export async function backupDownloadGateway(env:Env,sql:TenantSql,ctx:SessionContext,body:Record<string,unknown>,origin:string){
  if(ctx.role!=="system_admin"||ctx.assuranceLevel<2)fail("A verified System Administrator session is required","mfa_required",403);
  await licence(sql,ctx,"manual_backup",false);
  const id=String(body.backup_id||"");if(!/^[0-9a-f-]{36}$/i.test(id))fail("backup_id is required","validation_error",422);
  const backup=await getBackup(sql,ctx,id);if(!backup||backup.status!=="completed"||backup.backup_type!=="full")fail("Completed encrypted backup not found","backup_not_found",404);
  const inventory=await getInventory(sql,ctx,id),prefix=`full/${backup.backup_key}/`;
  const paths=[backup.storage_path,backup.manifest_path,backup.database_path,...inventory.map(x=>x.backup_path)].filter(Boolean);
  const unique=[...new Set(paths)];
  if(!unique.length||unique.length>5005||unique.some(path=>!path.startsWith(prefix)))fail("Backup inventory is invalid","backup_inventory_invalid",409);
  const files=[] as Array<{path:string;relative_path:string;url:string}>;
  for(const path of unique){
    const key=backupR2Key(ctx.tenantId,path);
    if(!(await env.OBJECTS.head(key)))fail(`Backup object missing: ${path}`,"backup_object_missing",404);
    const token=await signTransfer(env,{op:"download",tenantId:ctx.tenantId,key,exp:Math.floor(Date.now()/1000)+600});
    files.push({path,relative_path:path.slice(prefix.length),url:`${origin}/api/backup/transfer?token=${encodeURIComponent(token)}`});
  }
  await tenantTx<any[]>(sql,ctx,txn=>[txn`select audit.record_auth_event(
    ${ctx.tenantId}::uuid,${ctx.userId}::uuid,'backup.package_download_authorized',
    ${JSON.stringify({backup_id:id,backup_key:backup.backup_key,file_count:files.length,expires_in_seconds:600,storage_provider:"cloudflare-r2"})}::jsonb
  )`]).catch(()=>undefined);
  return {ok:true,backup_id:id,backup_key:backup.backup_key,tenant_code:ctx.tenantCode,tenant_name:ctx.tenantName,created_at:backup.created_at,verification_status:backup.verification_status,expires_in_seconds:600,storage_provider:"cloudflare-r2",files};
}

async function purgeBackupCandidate(env:Env,sql:TenantSql,ctx:SessionContext,row:any){
  const id=String(row?.id||""),key=String(row?.backup_key||"");if(!id||!key)return false;
  const [purgedRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_purge_backup(${id}::uuid) purged`]);
  const purged=(purgedRows[0] as any)?.purged===true;
  if(purged)await removeBackupPrefix(env,sql,ctx,`full/${key}`).catch(e=>console.error(JSON.stringify({level:"error",service:"backup-maintenance",backupId:id,message:String((e as any)?.message||e)})));
  return purged;
}

// Failed backup attempts are user-removable only through a verified System Administrator session.
async function deleteFailedBackup(env:Env,sql:TenantSql,ctx:SessionContext,id:string){
  if(ctx.assuranceLevel<2)fail("Multi-factor authentication is required to delete failed backup records","mfa_required",403);
  if(!/^[0-9a-f-]{36}$/i.test(id))fail("backup_id is required","validation_error",422);
  const backup=await getBackup(sql,ctx,id);
  if(!backup||backup.status!=="failed"||backup.backup_type!=="full")fail("Failed full backup not found","backup_not_found",404);
  const purged=await purgeBackupCandidate(env,sql,ctx,backup);
  if(!purged)fail("This failed backup is referenced by recovery history and cannot be deleted","backup_delete_conflict",409);
  await tenantTx<any[]>(sql,ctx,txn=>[txn`select audit.record_auth_event(
    ${ctx.tenantId}::uuid,${ctx.userId}::uuid,'backup.failed_record_deleted',
    ${JSON.stringify({backup_id:id,backup_key:backup.backup_key})}::jsonb
  )`]).catch(()=>undefined);
  return {ok:true,status:"deleted",backup_id:id};
}

export async function performStorageMaintenance(env:Env,sql:TenantSql,ctx:SessionContext){
  if(ctx.role!=="system_admin"||ctx.assuranceLevel<2)fail("A verified System Administrator session is required","mfa_required",403);
  const [staleRows,restoreRows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_reconcile_stale_backups() count`,
    txn`select public.backup_worker_reconcile_stale_restore_jobs() jobs`
  ]);
  const staleBackups=Number((staleRows[0] as any)?.count||0),restoreJobs=asArray<any>((restoreRows[0] as any)?.jobs);
  let restoreUploadsRemoved=0;
  for(const job of restoreJobs){
    const path=String(job?.import_path||""),id=String(job?.id||"");if(!path||!id)continue;
    const key=backupR2Key(ctx.tenantId,path);
    await env.OBJECTS.delete(key).catch(()=>undefined);
    await tenantTx<any[]>(sql,ctx,txn=>[
      txn`select public.backup_worker_mark_r2_deleted(${ctx.tenantId}::uuid,${key})`,
      txn`select public.backup_worker_clear_restore_import_path(${id}::uuid)`
    ]).catch(()=>undefined);
    restoreUploadsRemoved++;
  }

  const settings=await readTable(sql,ctx,"school_settings"),backups=await readTable(sql,ctx,"backup_exports");
  const minimum=Math.min(365,Math.max(1,Number((settings[0] as any)?.backup_minimum_copies??2)||2));
  const completed=backups.filter((x:any)=>x.status==="completed"&&x.backup_type==="full").sort((a:any,b:any)=>Date.parse(String(b.created_at||""))-Date.parse(String(a.created_at||"")));
  const failed=backups.filter((x:any)=>x.status==="failed"&&x.backup_type==="full");
  let failedPurged=0,expiredPurged=0;
  for(const row of failed)if(await purgeBackupCandidate(env,sql,ctx,row))failedPurged++;
  for(let i=minimum;i<completed.length;i++){
    const row:any=completed[i],expires=Date.parse(String(row.expires_at||""));
    if(Number.isFinite(expires)&&expires<Date.now()&&await purgeBackupCandidate(env,sql,ctx,row))expiredPurged++;
  }
  return {status:"completed",stale_backups_reconciled:staleBackups,failed_backups_purged:failedPurged,expired_backups_purged:expiredPurged,restore_uploads_removed:restoreUploadsRemoved,minimum_copies:minimum};
}

async function runRecoveryTest(env:Env,sql:TenantSql,ctx:SessionContext,backupId:string){
  if(!/^[0-9a-f-]{36}$/i.test(backupId))fail("backup_id is required","validation_error",422);
  const [startRows]=await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_recovery_test_begin(${backupId}::uuid,${ctx.userId}::uuid) run_id`]);
  const runId=String((startRows[0] as any)?.run_id||"");if(!runId)fail("Recovery rehearsal record could not be created");
  try{
    const result=await verifyBackup(env,sql,ctx,backupId);
    const notes="Recovery rehearsal passed. The encrypted database was reconstructed in memory and all protected R2 objects were decrypted and checksum-verified without overwriting production data.";
    await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_recovery_test_complete(
      ${runId}::uuid,'passed',${Number(result.checked_tables||0)}::integer,${Number(result.checked_rows||0)}::bigint,
      ${Number(result.checked_objects||0)}::integer,${Number(result.checked_bytes||0)}::bigint,${notes},''
    )`]);
    return {...result,recovery_test_id:runId,recovery_status:"passed",
      recovery_method:"in_memory_checksum_rehearsal",
      physical_database_restored:false,protected_storage_restored:false,
      full_school_recovery_certified:false};
  }catch(e:any){
    await tenantTx<any[]>(sql,ctx,txn=>[txn`select public.backup_worker_recovery_test_complete(
      ${runId}::uuid,'failed',0,0,0,0,'Recovery rehearsal failed before production data was changed.',${String(e?.message||e).slice(0,1900)}
    )`]).catch(()=>undefined);
    throw e;
  }
}

async function schedulePolicy(env:Env,sql:TenantSql,ctx:SessionContext){
  const [policyRows,featureRows,snapshotRows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_schedule_policy() result`,
    txn`select public.license_feature_enabled('scheduled_backup') enabled`,
    txn`select public.license_snapshot_for_role('system_admin') result`
  ]);
  const policy=(policyRows[0] as any)?.result||{},snapshot=(snapshotRows[0] as any)?.result||{};
  return {
    ...policy,
    scheduled_available:(featureRows[0] as any)?.enabled===true,
    // Controls are disabled until both rollout flag and tenant journal schema
    // are ready. A "recovery" job is currently an integrity rehearsal only.
    integrity_verification_available:backupAsyncEnabled(env)&&await backupAsyncSchemaInstalled(sql),
    recovery_reconciliation_available:env.BACKUP_RECOVERY_RECONCILIATION_ENABLED==="true"&&await backupReconciliationSchemaInstalled(sql),
    independent_restore_certified:false,
    plan_code:String(snapshot?.plan?.code||snapshot?.plan_code||"")
  };
}

async function setSchedulePolicy(env:Env,sql:TenantSql,ctx:SessionContext,mode:string){
  if(ctx.assuranceLevel<2)fail("Multi-factor authentication is required to change automatic backup settings","mfa_required",403);
  const normalized=String(mode||"").trim().toLowerCase();
  if(!["off","weekly","monthly"].includes(normalized))fail("Backup schedule must be Off, Weekly, or Monthly","validation_error",422);
  if(normalized!=="off")await licence(sql,ctx,"scheduled_backup",true);
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_worker_set_schedule_policy(${normalized},${ctx.userId}::uuid) result`
  ]);
  const policy=(rows[0] as any)?.result||{};
  return {...policy,scheduled_available:normalized!=="off"?true:(await schedulePolicy(env,sql,ctx)).scheduled_available};
}

export async function handleScheduledBackupCompat(env:Env,sql:TenantSql,ctx:SessionContext,body:Record<string,unknown>){
  if(ctx.role!=="system_admin")fail("School System Administrator access required","forbidden",403);
  const action=String(body.action||"backup_now");
  if(action==="backup_now"){
    const backup=await performFullBackup(env,sql,ctx,"manual");
    if(!backup?.id)fail("The school backup could not be created","backup_create_failed",500);
    // Creation is complete independently of verification. Never run a full
    // 167MB+ decrypt/checksum workload inside a browser HTTP request.
    if(!backupAsyncEnabled(env))
      return {...backup,ready:false,verification_status:"not_tested",
        verification_message:"Encrypted backup saved. Resumable verification is not enabled."};
    const job=await queueBackupVerification(env,sql,ctx,String(backup.id),"verification");
    // Do not let queued job.status shadow backup.status='completed'!
    return {...backup,...job,status:"completed",job_status:String(job.status),
      ready:false,verification_status:"not_tested"};
  }
  if(action==="create")return performFullBackup(env,sql,ctx,"manual");
  if(action==="policy")return schedulePolicy(env,sql,ctx);
  if(action==="set_schedule")return setSchedulePolicy(env,sql,ctx,String(body.mode||""));
  if(action==="verify")return queueBackupVerification(env,sql,ctx,String(body.backup_id||""),"verification");
  if(action==="verify_latest"){
    const latest=await getBackup(sql,ctx,null);
    if(!latest)fail("No completed backup exists","backup_not_found",404);
    return queueBackupVerification(env,sql,ctx,latest.id,"verification");
  }
  if(action==="recovery_test")return queueBackupVerification(env,sql,ctx,String(body.backup_id||""),"recovery");
  if(action==="job_status")return backupJobStatus(env,sql,ctx,String(body.job_id||""));
  if(action==="job_latest")return latestBackupJob(env,sql,ctx,String(body.backup_id||""));
  if(action==="recovery_review_candidates")return recoveryReconciliationPreview(env,sql,ctx);
  if(action==="recovery_reconcile_one")return reconcileLegacyRecoveryAttempt(env,sql,ctx,body);
  if(action==="delete_failed")return deleteFailedBackup(env,sql,ctx,String(body.backup_id||""));
  if(action==="storage_maintenance")return performStorageMaintenance(env,sql,ctx);
  fail("Unsupported backup action","unsupported_action",400);
}

export async function dispatchScheduledBackups(env:Env){
  const master=db(env);
  const tenants=await master`
    select tenant_id,tenant_code,school_name,database_name
      from platform.tenant_control
     where status='active' and database_state='isolated_ready' and database_name is not null
     order by tenant_code
     limit 500
  `;
  let completed=0,failed=0,skipped=0;
  for(let offset=0;offset<tenants.length;offset+=2){
    const batch=(tenants as any[]).slice(offset,offset+2);
    const results=await Promise.allSettled(batch.map(async tenant=>{
      const sql=tenantDb(env,String(tenant.database_name));
      const rows=await sql`select public.backup_worker_scheduled_context() context`;
      const raw=(rows[0] as any)?.context;
      if(!raw){skipped++;return;}
      const ctx:SessionContext={
        sessionId:"scheduled-backup",
        userId:String(raw.user_id),
        tenantId:String(raw.tenant_id),
        tenantCode:String(raw.tenant_code),
        tenantName:String(raw.tenant_name),
        databaseName:String(tenant.database_name),
        role:"system_admin",
        assuranceLevel:2,
        email:String(raw.email||""),
        displayName:String(raw.display_name||"System Administrator")
      };
      const policy=await schedulePolicy(env,sql,ctx);
      const mode=String(policy.mode||"off");
      if(!policy.scheduled_available||!["weekly","monthly"].includes(mode)){skipped++;return;}
      const nextAt=Date.parse(String(policy.next_scheduled_backup_at||""));
      if(Number.isFinite(nextAt)&&nextAt>Date.now()){skipped++;return;}
      await performStorageMaintenance(env,sql,ctx);
      const backup=await performFullBackup(env,sql,ctx,"scheduled");
      if(backup?.id&&backupAsyncEnabled(env))
        await queueBackupVerification(env,sql,ctx,String(backup.id),"verification");
      else if(backup?.id)
        console.warn(JSON.stringify({service:"scheduled-backup",event:"verification_not_configured",tenant:ctx.tenantCode}));
      completed++;
    }));
    for(const result of results)if(result.status==="rejected"){
      failed++;
      console.error(JSON.stringify({level:"error",service:"scheduled-backup",message:String(result.reason?.message||result.reason)}));
    }
  }
  const summary={completed,failed,skipped,tenants:tenants.length};
  console.log(JSON.stringify({level:"info",service:"scheduled-backup",...summary}));
  return summary;
}

// Release-gated durable verification, designed for Workers with sufficient CPU
// quota. Each Cron invocation verifies at most ONE bounded stage/one R2 item.
// No API request performs the whole restore rehearsal anymore.
type VerificationKind="verification"|"recovery";
type VerificationClaim={
  id:string;backup_id:string;kind:VerificationKind;phase:"manifest"|"database"|"objects"|"finalize";
  next_object:number;total_objects:number;checked_tables:number;checked_rows:number;
  checked_objects:number;checked_bytes:number;lease_token:string;attempts:number;
};
function backupAsyncEnabled(env:Env){return env.BACKUP_ASYNC_VERIFY_ENABLED==="true";}
async function backupReconciliationSchemaInstalled(sql:TenantSql){
  const rows=await sql`select
    to_regclass('public.backup_recovery_reconciliation_events') is not null as ledger,
    to_regprocedure('public.backup_recovery_reconcile_one(uuid,uuid,timestamp with time zone,text)') is not null as reconcile,
    to_regprocedure('public.backup_recovery_review_candidates(uuid)') is not null as preview`;
  return (rows[0] as any)?.ledger===true&&(rows[0] as any)?.reconcile===true&&
    (rows[0] as any)?.preview===true;
}
async function requireRecoveryReconciliation(env:Env,sql:TenantSql,ctx:SessionContext){
  if(env.BACKUP_RECOVERY_RECONCILIATION_ENABLED!=="true"||
     !await backupReconciliationSchemaInstalled(sql))
    fail("Historical recovery review is unavailable until the protected audit schema is certified",
      "recovery_reconciliation_not_configured",503);
  if(ctx.role!=="system_admin"||ctx.assuranceLevel<2)
    fail("MFA-qualified system administrator required","mfa_required",403);
  await licence(sql,ctx,"manual_backup",false);
}
async function recoveryReconciliationPreview(env:Env,sql:TenantSql,ctx:SessionContext){
  await requireRecoveryReconciliation(env,sql,ctx);
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_recovery_review_candidates(${ctx.userId}::uuid) result`
  ]);
  return (rows[0] as any)?.result||{candidates:[]};
}
async function reconcileLegacyRecoveryAttempt(
  env:Env,sql:TenantSql,ctx:SessionContext,body:Record<string,unknown>
){
  await requireRecoveryReconciliation(env,sql,ctx);
  const id=String(body.recovery_test_id||"");
  const startedAt=String(body.expected_started_at||"");
  const reason=String(body.reason_code||"");
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    fail("A valid recovery rehearsal ID is required","validation_error",422);
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(startedAt)||
     !Number.isFinite(Date.parse(startedAt)))
    fail("Original rehearsal timestamp is required","validation_error",422);
  if(!["legacy_worker_exit_unconfirmed","legacy_cpu_limit_suspected",
        "operator_confirmed_worker_exit"].includes(reason))
    fail("Select a documented interruption reason","validation_error",422);
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_recovery_reconcile_one(
      ${id}::uuid,${ctx.userId}::uuid,${startedAt}::timestamptz,${reason}) result`
  ]);
  return (rows[0] as any)?.result||{status:"not_reconciled"};
}
function backupAsyncUnavailable():never{
  fail("Resumable verification is not yet certified on this Worker. No backup data was modified. Contact the platform administrator.","backup_verification_not_configured",503);
}
async function backupAsyncSchemaInstalled(sql:TenantSql){
  const rows=await sql`select
    to_regclass('public.backup_verification_jobs') is not null as jobs,
    to_regprocedure('public.backup_async_claim()') is not null as claim,
    to_regprocedure('public.backup_recovery_reconcile_one(uuid,uuid,timestamp with time zone,text)') is not null as audited_reconciliation`;
  return (rows[0] as any)?.jobs===true&&(rows[0] as any)?.claim===true&&
    (rows[0] as any)?.audited_reconciliation===true;
}
async function queueBackupVerification(
  env:Env,sql:TenantSql,ctx:SessionContext,backupId:string,kind:VerificationKind
){
  if(!backupAsyncEnabled(env))backupAsyncUnavailable();
  await licence(sql,ctx,"manual_backup",false);
  if(ctx.assuranceLevel<2)fail("MFA required to verify school backups","mfa_required",403);
  if(!/^[0-9a-f-]{36}$/i.test(backupId))fail("A valid backup ID is required","validation_error",422);
  if(!await backupAsyncSchemaInstalled(sql))backupAsyncUnavailable();
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_async_begin(${backupId}::uuid,${ctx.userId}::uuid,${kind}) result`
  ]);
  const job=(rows[0] as any)?.result;
  if(!job?.job_id)fail("Unable to enqueue backup verification","backup_job_enqueue_failed",503);
  return {...job,backup_id:backupId,ready:false,queued:true};
}
async function latestBackupJob(env:Env,sql:TenantSql,ctx:SessionContext,backupId:string){
  if(!backupAsyncEnabled(env))return {status:"not_configured"};
  await licence(sql,ctx,"manual_backup",false);
  if(ctx.assuranceLevel<2)fail("MFA required","mfa_required",403);
  if(!/^[0-9a-f-]{36}$/i.test(backupId))fail("Invalid backup ID","validation_error",422);
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_async_latest(${backupId}::uuid,${ctx.userId}::uuid) result`
  ]);
  return (rows[0] as any)?.result||{status:"none"};
}
async function backupJobStatus(env:Env,sql:TenantSql,ctx:SessionContext,jobId:string){
  if(!backupAsyncEnabled(env))backupAsyncUnavailable();
  await licence(sql,ctx,"manual_backup",false);
  if(ctx.assuranceLevel<2)fail("MFA required","mfa_required",403);
  if(!/^[0-9a-f-]{36}$/i.test(jobId))fail("Invalid verification job","validation_error",422);
  const [rows]=await tenantTx<any[]>(sql,ctx,txn=>[
    txn`select public.backup_async_status(${jobId}::uuid,${ctx.userId}::uuid) result`
  ]);
  const job=(rows[0] as any)?.result;
  if(!job)fail("Verification job not found","backup_job_missing",404);
  return job;
}
async function verifyStageManifest(
  env:Env,sql:TenantSql,ctx:SessionContext,backup:BackupRow,material:{key:CryptoKey;hint:string}
){
  const manifest=JSON.parse(dec.decode(await decryptPayload(await readBackupBytes(env,ctx,backup.manifest_path),material.key))) as BackupManifest;
  if(manifest.format_version!==FORMAT_VERSION||manifest.backup_id!==backup.id||manifest.backup_key!==backup.backup_key||
      manifest.encryption?.key_hint!==material.hint)
    fail("Encrypted manifest identity or encryption key is invalid","backup_manifest_invalid",422);
  if(manifest.database.path!==backup.database_path||!manifest.database.checksum)
    fail("Encrypted backup database path or checksum is invalid","backup_manifest_invalid",422);
  const inventory=await getInventory(sql,ctx,backup.id);
  const items=asArray<StoredObject>(manifest.storage?.objects);
  if(inventory.length!==items.length)
    fail("Encrypted R2 inventory count does not match the manifest","backup_inventory_failed",422);
  const index=new Map(items.map(item=>[item.backup_path,item]));
  if(index.size!==items.length)
    fail("Encrypted R2 manifest contains duplicate backup object paths","backup_inventory_failed",422);
  for(const item of inventory){
    const original=index.get(item.backup_path);
    if(!original||original.checksum!==item.checksum||Number(original.original_size)!==Number(item.original_size)
        ||original.source_bucket!==item.source_bucket||original.source_path!==item.source_path)
      fail("Encrypted R2 inventory disagrees with the signed manifest","backup_inventory_failed",422);
  }
  return {manifest,inventory};
}
async function advanceBackupJob(sql:TenantSql,claim:VerificationClaim,phase:string,
  nextPhase:string,nextObject:number,total:number,tables=0,rows=0,objects=0,bytes=0){
  const r=await sql`select public.backup_async_advance(
    ${claim.id}::uuid,${claim.lease_token}::uuid,${phase},${nextPhase},
    ${nextObject},${total},${tables},${rows}::bigint,${objects},${bytes}::bigint
  ) advanced`;
  if((r[0] as any)?.advanced!==true)
    fail("Verification lease expired or checkpoint moved","backup_job_lease_lost",409);
}
async function processBackupVerificationStage(
  env:Env,sql:TenantSql,ctx:SessionContext,claim:VerificationClaim
){
  const backup=await getBackup(sql,ctx,claim.backup_id);
  if(!backup||backup.status!=="completed"||backup.backup_type!=="full")
    fail("Completed full backup is unavailable","backup_not_found",404);
  const material=await encryptionMaterial(env);
  const phase=claim.phase;
  if(phase==="finalize"){
    const rows=await sql`select public.backup_async_finish(
      ${claim.id}::uuid,${claim.lease_token}::uuid) finished`;
    if((rows[0] as any)?.finished!==true)
      fail("Final checksum checkpoint or lease is incomplete","backup_job_lease_lost",409);
    return "passed";
  }
  const {manifest,inventory}=await verifyStageManifest(env,sql,ctx,backup,material);
  if(phase==="manifest"){
    await advanceBackupJob(sql,claim,"manifest","database",0,inventory.length);
    return "progress";
  }
  if(phase==="database"){
    // This is one isolated stage, not combined with 93+ stored objects.
    // Never automatically downgrade a too-large or unverified snapshot.
    const sealed=await readBackupBytes(env,ctx,manifest.database.path);
    if(sealed.byteLength>64*1024*1024)
      fail("Database encrypted snapshot exceeds the staged Worker memory budget","backup_job_resource_limit",503);
    const databaseBytes=await gunzip(await decryptPayload(sealed,material.key));
    if(databaseBytes.byteLength>96*1024*1024)
      fail("Decompressed database exceeds the staged Worker memory budget","backup_job_resource_limit",503);
    if(await sha256Bytes(databaseBytes)!==manifest.database.checksum)
      fail("Database snapshot checksum failed","backup_checksum_failed",422);
    const payload=JSON.parse(dec.decode(databaseBytes)) as any;
    let tables=0,rows=0;
    for(const [table,count] of Object.entries(manifest.database.row_counts||{})){
      const source=table==="auth_users"?payload.auth_users:payload.tables?.[table];
      if(!Array.isArray(source)||source.length!==Number(count))
        fail("Database table row count is inconsistent","backup_row_count_failed",422);
      tables++;rows+=source.length;
    }
    if(tables<1)fail("Database manifest declares no verified tables","backup_manifest_invalid",422);
    await advanceBackupJob(sql,claim,"database",inventory.length===0?"finalize":"objects",0,inventory.length,tables,rows);
    return "progress";
  }
  if(phase==="objects"){
    const offset=Number(claim.next_object);
    if(!Number.isInteger(offset)||offset<0||offset>=inventory.length||inventory.length!==claim.total_objects)
      fail("Verification journal offset or inventory changed","backup_job_state_invalid",422);
    const item=inventory[offset];
    if(Number(item.encrypted_size||0)>32*1024*1024)
      fail("Single encrypted object exceeds the staged Worker memory budget","backup_job_resource_limit",503);
    const original=await decryptPayload(await readBackupBytes(env,ctx,item.backup_path),material.key);
    if(original.byteLength!==Number(item.original_size)||await sha256Bytes(original)!==item.checksum)
      fail("Protected storage object failed checksum validation","backup_storage_checksum_failed",422);
    const next=offset+1;
    await advanceBackupJob(sql,claim,"objects",next===inventory.length?"finalize":"objects",
      next,inventory.length,0,0,1,original.byteLength);
    return "progress";
  }
  fail("Unsupported persisted verification phase","backup_job_state_invalid",422);
}
export async function dispatchBackupVerificationJobs(env:Env,scheduledTime?:number){
  if(!backupAsyncEnabled(env))return {disabled:true,processed:0};
  const master=db(env);
  // DEFAULT: one tenant stage per dedicated TWO-minute Cron. Two stages is
  // an explicitly controlled QA capacity experiment, never a production default.
  // This improves a 10-school mathematical bound from 80h to 32h, but remains
  // unverified under live Worker CPU, retries and multi-school conditions.
  // Sequential processing bounds peak isolate memory; scheduled invocations
  // still share one CPU budget, so this is NOT a production SLA certification.
  const stagesPerTick=env.APP_ORIGIN==="https://edusentia-library-staging.pages.dev" &&
    env.BACKUP_VERIFY_STAGE_BATCH_STAGING==="2" ? 2 : 1;
  // The rotated contiguous window advances by batch size. Every eligible
  // school appears in the full roster, including positions after the first
  // 100. No tenant is processed twice within the same Cron tick.
  // Use scheduledTime (UTC epoch ms) rather than wall-clock receipt time:
  // delayed delivery must not silently shift a school's fair roster slot.
  const scheduledEpoch=Number.isFinite(scheduledTime)?Math.floor(Number(scheduledTime)/1000):
    Math.floor(Date.now()/1000);
  const tenants=await master`
    with active as (
      select tenant_code,database_name,
        row_number() over (order by tenant_code)-1 as position,
        count(*) over () as total
      from platform.tenant_control
      where status='active' and database_state='isolated_ready'
        and database_name is not null
    ), slot as (
      select floor(${scheduledEpoch}::bigint/120)::bigint as tick
    )
    select a.tenant_code,a.database_name
    from active a cross join slot s
    where mod(a.position-mod(s.tick*${stagesPerTick}::bigint,a.total)+a.total,a.total)
      <${stagesPerTick}::bigint
    order by mod(a.position-mod(s.tick*${stagesPerTick}::bigint,a.total)+a.total,a.total)
    limit ${stagesPerTick}`;
  let processed=0,failed=0,skipped=0;
  const stagingTelemetry=env.APP_ORIGIN==="https://edusentia-library-staging.pages.dev";
  const batchStarted=stagingTelemetry?performance.now():0;
  // One stage per selected tenant, maximum two only in explicitly opted-in
  // staging. A 15s elapsed-time cutoff prevents starting a second large
  // stage late in a shared 30s CPU-budget invocation; Cloudflare's own
  // cpuTimeMs and exceededMemory must still be checked independently.
  for(const tenant of tenants as any[]){
    if(stagesPerTick>1&&performance.now()-batchStarted>15000){
      skipped++;
      console.warn(JSON.stringify({service:"backup-async-verify",
        event:"qa_stage_batch_wall_budget_reached",stage_batch:stagesPerTick}));
      break;
    }
    try{
      const sql=tenantDb(env,String(tenant.database_name));
      if(!await backupAsyncSchemaInstalled(sql)){
        // When verification is enabled, missing migrations or functions are a
        // configuration failure, NOT an idle queue. Never silently consume
        // the tenant's scheduling slot and mask a broken recovery SLA.
        failed++;
        console.error(JSON.stringify({service:"backup-async-verify",
          event:"configuration_error",code:"backup_verification_schema_not_certified"}));
        continue;
      }
      // Exact school/administrator context, never access another school's DB.
      const rows=await sql`select public.backup_worker_scheduled_context() context`;
      const raw=(rows[0] as any)?.context;
      if(!raw){skipped++;continue;}
      const ctx:SessionContext={
        sessionId:"backup-verify-cron",userId:String(raw.user_id),
        tenantId:String(raw.tenant_id),tenantCode:String(raw.tenant_code),
        tenantName:String(raw.tenant_name),databaseName:String(tenant.database_name),
        role:"system_admin",assuranceLevel:2,email:String(raw.email||""),
        displayName:"Backup verification service"
      };
      // Historical incomplete rehearsals are NEVER bulk-updated by Cron.
      // An MFA-qualified administrator may review and reconcile one ID at a
      // time through the audited 0095 operator workflow.
      const claimRows=await sql`select public.backup_async_claim() claim`;
      const claim=(claimRows[0] as any)?.claim as VerificationClaim|null;
      if(!claim?.id){skipped++;continue;}
      const stageStarted=stagingTelemetry?performance.now():0;
      try{
        await processBackupVerificationStage(env,sql,ctx,claim);
        processed++;
        if(stagingTelemetry)console.info(JSON.stringify({
          service:"backup-async-verify",event:"qa_checkpoint_verified",
          phase:claim.phase,stage_batch:stagesPerTick,
          elapsed_wall_ms:Math.round(performance.now()-stageStarted)
        }));
      }catch(err:any){
        const code=String(err?.code||"backup_job_execution_error");
        const integrity=Number(err?.status)===422||Number(err?.status)===404;
        await sql`select public.backup_async_release(
          ${claim.id}::uuid,${claim.lease_token}::uuid,${code},${integrity})`.catch(()=>undefined);
        failed++;
        console.error(JSON.stringify({service:"backup-async-verify",code,
          phase:claim.phase,...(stagingTelemetry?{
            event:"qa_checkpoint_failed",stage_batch:stagesPerTick,
            elapsed_wall_ms:Math.round(performance.now()-stageStarted)
          }:{})}));
      }
    }catch(err:any){
      failed++;
      console.error(JSON.stringify({service:"backup-async-verify",
        code:String(err?.code||"dispatch_error")}));
    }
  }
  return {disabled:false,processed,failed,skipped};
}
