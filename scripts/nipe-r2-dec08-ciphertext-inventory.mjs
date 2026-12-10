// Verified Nipe 8 December encrypted archive: R2 INVENTORY ONLY.
// No R2 GET ciphertext, PUT, DELETE, Neon write, Worker deployment or Paystack.
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const SOURCE='edusentia-enterprise-neon';
const RECOVERY='edusentia-nipe-disaster-recovery';
const HOST='ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech';
const BACKUP_ID='0a86c3fd-27a2-4b2f-bfd5-fa308c2f93d1';
const REQUIRED=['index.json','manifest.json.nisb','database/database.json.gz.nisb'];
const sha=s=>createHash('sha256').update(s).digest('hex');
const stop=m=>{throw Error('Nipe encrypted R2 inventory check blocked: '+m);};
const requireTrue=(value,msg)=>{if(!value)stop(msg);};

export function validateProductionUrl(raw){
  let url;try{url=new URL(raw||'');}catch{stop('Protected production runtime connection missing');}
  const host=url.hostname.replace('-pooler.','.');
  requireTrue(['postgres:','postgresql:'].includes(url.protocol)&&host===HOST&&
    url.username==='edusentia_runtime'&&Boolean(url.password)&&url.pathname==='/edusentia',
    'Nonproduction database, non-runtime login or unapproved host');
  requireTrue(!url.hash&&!url.searchParams.has('options'),
    'Unexpected connection options');
  requireTrue(!url.searchParams.has('sslmode')||
    ['require','verify-full'].includes(url.searchParams.get('sslmode')),
    'TLS settings are unsafe');
  url.hostname=host;
  if(!url.searchParams.has('sslmode'))url.searchParams.set('sslmode','require');
  return url;
}
export function checkInventory({tenantId,backup,source,destination,now=new Date()}){
  requireTrue(/^[a-f0-9-]{36}$/i.test(tenantId)&&
    backup?.id===BACKUP_ID&&backup.status==='completed'&&
    backup.backup_type==='full'&&backup.encrypted===true&&
    backup.verification_status==='passed'&&
    /^[A-Za-z0-9_-]{8,80}$/.test(backup.backup_key)&&
    Number.isSafeInteger(backup.encrypted_count)&&backup.encrypted_count>0&&
    new Date(backup.expires_at)>now,
    'Backup identity, encryption, verification or retention mismatch');
  requireTrue(backup.manifest_path==='full/'+backup.backup_key+'/manifest.json.nisb'&&
    backup.database_path==='full/'+backup.backup_key+'/database/database.json.gz.nisb',
    'Encrypted backup paths are inconsistent');
  requireTrue(backup.recovery_passed===true,'No linked passed application recovery rehearsal');
  const prefix='tenants/'+tenantId.toLowerCase()+'/system-backups/full/'+backup.backup_key+'/';
  const expected=backup.encrypted_count+3;
  requireTrue(Array.isArray(source)&&source.length===expected,
    'Production source archive object count differs from verified backup inventory');
  requireTrue(Array.isArray(destination)&&destination.length<=expected,
    'Recovery bucket contains unexpected archive objects');
  const sourceMap=new Map();
  let bytes=0;
  for(const item of source){
    requireTrue(typeof item?.key==='string'&&item.key.startsWith(prefix)&&
      Number.isSafeInteger(item.size)&&item.size>=0,
      'Invalid production ciphertext metadata');
    const rel=item.key.slice(prefix.length);
    requireTrue(rel!==''&&!rel.includes('\\')&&!rel.includes('\0')&&
      !rel.split('/').some(v=>!v||v==='.'||v==='..')&&!sourceMap.has(rel),
      'Unsafe or duplicate archive key');
    sourceMap.set(rel,item.size);
    bytes+=item.size;
  }
  for(const n of REQUIRED)requireTrue(sourceMap.has(n),'Required encrypted archive component absent');
  requireTrue(bytes>Number(backup.storage_bytes)&&bytes<=1073741824,
    'Full R2 archive bytes inconsistent with encrypted attachment inventory');
  const seen=new Set();
  for(const obj of destination){
    requireTrue(typeof obj?.key==='string'&&obj.key.startsWith(prefix)&&
      !seen.has(obj.key)&&sourceMap.get(obj.key.slice(prefix.length))===obj.size,
      'Unexpected or changed recovery-bucket ciphertext metadata');
    seen.add(obj.key);
  }
  return Object.freeze({
    sourceObjects:source.length,
    recoveryObjects:destination.length,
    expectedObjects:expected,
    sourceBytes:bytes,
    encryptedStorageObjects:backup.encrypted_count,
    backupId:BACKUP_ID,
    selectedBackupKeySha256:sha(backup.backup_key),
    sourceInventoryComplete:true,
    recoveryCopyComplete:destination.length===expected,
    byteForByteReadbackVerified:false,
    independentPhysicalRestoreVerified:false,
    sourceModified:false,
    recoveryModified:false
  });
}
async function listR2(account,token,bucket,prefix,fetcher=fetch){
  const items=[];let cursor='';
  for(let page=0;page<20;page++){
    const u=new URL('https://api.cloudflare.com/client/v4/accounts/'+account+
      '/r2/buckets/'+bucket+'/objects');
    u.searchParams.set('prefix',prefix);u.searchParams.set('per_page','1000');
    if(cursor)u.searchParams.set('cursor',cursor);
    let response;
    try{
      response=await fetcher(u.toString(),{method:'GET',redirect:'error',
        headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(60000)});
    }catch{stop('Cloudflare R2 LIST transport unavailable');}
    const data=await response.json().catch(()=>null);
    requireTrue(response.ok&&data?.success===true&&Array.isArray(data.result),
      'Read-only Cloudflare R2 LIST failed for '+bucket+' (HTTP '+response.status+')');
    for(const item of data.result)items.push({key:item.key,size:item.size});
    if(data.result_info?.is_truncated!==true)return items;
    cursor=data.result_info?.cursor;
    requireTrue(typeof cursor==='string'&&cursor.length>0,'R2 pagination cursor missing');
  }
  stop('R2 archive inventory pagination exceeded');
}
export async function verifyLiveNipeR2Inventory({env=process.env,query,list=listR2}={}){
  const account=String(env.CLOUDFLARE_ACCOUNT_ID||'');
  const token=String(env.CLOUDFLARE_API_TOKEN||'');
  requireTrue(/^[0-9a-f]{32}$/i.test(account)&&token.length>=20,
    'Protected Cloudflare read-only inventory access unavailable');
  const masterUrl=validateProductionUrl(env.NEON_DATABASE_URL||env.DATABASE_URL);
  if(!query){
    const {neon}=await import('@neondatabase/serverless');
    query=async (db,sql,values)=>{
      const u=new URL(masterUrl);u.pathname='/'+db;
      const sqlClient=neon(u.toString(),{fetchOptions:{cache:'no-store'}});
      return sqlClient.query(sql,values);
    };
  }
  const tenant=await query('edusentia',
    "SELECT tenant_id::text,tenant_code,database_name,plan_code FROM platform.tenant_control WHERE tenant_code=$1",
    ['NIS-000001']);
  requireTrue(tenant.length===1&&tenant[0].tenant_code==='NIS-000001'&&
    tenant[0].database_name==='edusentia_nis_000001'&&
    tenant[0].plan_code==='professional','Nipe master identity or prepayment plan changed');
  const rows=await query('edusentia_nis_000001',
    "SELECT b.id::text,b.backup_key,b.status,b.backup_type,b.encrypted,b.verification_status,b.expires_at,b.manifest_path,b.database_path,b.storage_bytes,(SELECT count(*)::int FROM public.backup_storage_objects o WHERE o.backup_export_id=b.id) encrypted_count, EXISTS(SELECT 1 FROM public.recovery_test_runs t WHERE t.backup_export_id=b.id AND t.status='passed' AND t.checked_tables>0 AND t.completed_at>=b.completed_at) recovery_passed FROM public.backup_exports b WHERE b.backup_type='full' AND b.status='completed' ORDER BY b.completed_at DESC LIMIT 1",
    []);
  requireTrue(rows.length===1&&rows[0].id===BACKUP_ID,
    'Latest completed full backup is not approved 8 December archive; selection must be reviewed');
  const backup={...rows[0],encrypted_count:Number(rows[0].encrypted_count)};
  const prefix='tenants/'+tenant[0].tenant_id.toLowerCase()+
    '/system-backups/full/'+backup.backup_key+'/';
  const [source,destination]=await Promise.all([
    list(account,token,SOURCE,prefix),list(account,token,RECOVERY,prefix)]);
  return checkInventory({tenantId:tenant[0].tenant_id,backup,source,destination});
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{
    const result=await verifyLiveNipeR2Inventory();
    console.log('NIPE_R2_READONLY_PASS '+JSON.stringify({
      backupId:result.backupId,
      sourceObjects:result.sourceObjects,recoveryObjects:result.recoveryObjects,
      sourceBytes:result.sourceBytes,
      sourceInventoryComplete:result.sourceInventoryComplete,
      recoveryCopyComplete:result.recoveryCopyComplete,
      independentPhysicalRestoreVerified:false}));
    if(process.env.GITHUB_STEP_SUMMARY){
      const {appendFileSync}=await import('node:fs');
      appendFileSync(process.env.GITHUB_STEP_SUMMARY,
        '### Nipe 8 December encrypted R2 inventory (READ ONLY)\n'+
        '- Production source ciphertext: '+result.sourceObjects+' objects, '+result.sourceBytes+' bytes.\n'+
        '- Recovery bucket copies: '+result.recoveryObjects+' of '+result.expectedObjects+'.\n'+
        '- Full object-by-object checksum readback: **NOT PERFORMED**.\n'+
        '- Full isolated NISB2/Neon recovery: **NOT CERTIFIED**.\n'+
        '- Production R2, Neon school records, Paystack and Worker: **UNCHANGED**.\n');
    }
  }catch(err){
    console.error('NIPE_R2_READONLY_BLOCKED: '+
      String(err?.message||'unexpected error').slice(0,220));
    process.exitCode=1;
  }
}
