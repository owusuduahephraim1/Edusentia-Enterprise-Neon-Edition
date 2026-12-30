import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {appendFileSync} from 'node:fs';

const hour=3600000;
const date=value=>typeof value==='string' ? Date.parse(value) : NaN;
function requireCheck(ok,code){if(!ok)throw new Error(code)}

export function verify(inventory,snapshots,expected,now=Date.now()){
  const {registered,distinctDatabases,verifiedTargets,templateLocked,latestRegistration,checkedAt}=inventory;
  requireCheck(expected.project && expected.branch && inventory.project===expected.project &&
    inventory.branch===expected.branch && inventory.master==='edusentia','SOURCE_MISMATCH');
  requireCheck(templateLocked===true,'TEMPLATE_NOT_LOCKED');
  requireCheck(Number.isSafeInteger(registered) && registered>0 &&
    registered===distinctDatabases && registered===verifiedTargets,'INCOMPLETE_INVENTORY');
  requireCheck(Math.abs(date(checkedAt)-now)<300000,'STALE_INVENTORY');
  requireCheck(Array.isArray(snapshots),'INVALID_PROVIDER_RESPONSE');
  // Creation time alone cannot establish the data timestamp of a historical snapshot.
  const valid=snapshots.filter(s=>s && typeof s.id==='string' && s.id &&
    s.source_branch_id===inventory.branch && date(s.timestamp)>=date(latestRegistration) &&
    date(s.timestamp)>=now-hour && date(s.timestamp)<=date(checkedAt) &&
    date(s.timestamp)<=now && date(s.created_at)<=now &&
    (s.expires_at==null || date(s.expires_at)>=now+24*hour));
  const point=valid.sort((a,b)=>date(b.timestamp)-date(a.timestamp))[0];
  requireCheck(point,'NO_RECENT_BRANCH_RECOVERY_POINT');
  return {registered,point:new Date(date(point.timestamp)).toISOString(),
    expiry:point.expires_at ? new Date(date(point.expires_at)).toISOString() : 'No expiry reported'};
}

// Scheduled monitoring never grants release clearance or creates paid snapshots.
export function monitor(inventory,snapshots,expected,now=Date.now()){
  const checkedAt=date(inventory.checkedAt);
  requireCheck(Number.isFinite(checkedAt)&&Math.abs(checkedAt-now)<300000,'STALE_INVENTORY');
  requireCheck(inventory.master==='edusentia'&&expected.project&&expected.branch&&
    inventory.project===expected.project&&inventory.branch===expected.branch,'SOURCE_MISMATCH');
  requireCheck(inventory.templateLocked===true,'TEMPLATE_NOT_LOCKED');
  requireCheck(Number.isSafeInteger(inventory.registered)&&inventory.registered>0&&
    inventory.registered===inventory.distinctDatabases&&inventory.registered===inventory.verifiedTargets,'INCOMPLETE_INVENTORY');
  requireCheck(Array.isArray(snapshots),'INVALID_PROVIDER_RESPONSE');
  const recent=snapshots.some(s=>s?.id&&s.source_branch_id===expected.branch&&
    date(s.timestamp)>=Math.max(date(inventory.latestRegistration),now-24*hour)&&
    date(s.timestamp)<=Math.min(checkedAt,now)&&date(s.created_at)<=now&&
    (s.expires_at==null||date(s.expires_at)>now));
  requireCheck(recent,'NO_BRANCH_SNAPSHOT_IN_LAST_DAY');
  return inventory.registered;
}

async function main(){
  const {EDUSENTIA_RECOVERY_PLATFORM_URL:url,EDUSENTIA_RECOVERY_NEON_API_KEY:key,
         RECOVERY_PROJECT_ID:project,RECOVERY_BRANCH_ID:branch}=process.env;
  requireCheck(key && url && /^[a-z0-9-]+$/.test(project||'') && /^br-[a-z0-9-]+$/.test(branch||''),'CONFIGURATION_REQUIRED');
  const db=new URL(url);
  requireCheck(['postgresql:','postgres:'].includes(db.protocol) && db.hostname.endsWith('.neon.tech'),'INVALID_DATABASE_HOST');
  const env={PATH:process.env.PATH,PGHOST:db.hostname,PGPORT:db.port||'5432',PGDATABASE:'edusentia',
    PGUSER:decodeURIComponent(db.username),PGPASSWORD:decodeURIComponent(db.password),
    PGSSLMODE:'verify-full',PGSSLROOTCERT:'/etc/ssl/certs/ca-certificates.crt',
    PGCONNECT_TIMEOUT:'10',PGOPTIONS:'-c default_transaction_read_only=on -c statement_timeout=15000'};
  const inventory=JSON.parse(execFileSync('psql',['-XqAtw','-v','ON_ERROR_STOP=1','-f',
    fileURLToPath(new URL('./platform-recovery.sql',import.meta.url))],
    {env,encoding:'utf8',timeout:30000,stdio:['ignore','pipe','pipe']}));
  const res=await fetch('https://console.neon.tech/api/v2/projects/'+project+'/snapshots',{
    headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(15000)});
  requireCheck(res.ok,'SNAPSHOT_LOOKUP_FAILED');
  const {snapshots}=await res.json();
  if(process.argv[2]==='--monitor'){
    const n=monitor(inventory,snapshots,{project,branch});
    console.log('Daily recovery inventory passed for '+n+' registered schools. A separate release check and restore test are required.');
    return;
  }
  const result=verify(inventory,snapshots,{project,branch});
  const summary=['## Platform database recovery inventory',
    'Registered school databases present: '+result.registered,
    'Production branch snapshot time: '+result.point,'Expires: '+result.expiry,
    'Empty template connection lock confirmed. Restore integrity and R2 coverage are separate checks.'].join('\n\n');
  console.log(summary);
  if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary+'\n');
}
if(process.argv[1]===fileURLToPath(import.meta.url))main().catch(error=>{
  console.error('::error::'+(/^[A-Z_]+$/.test(error.message)?error.message:'PLATFORM_CHECK_INCONCLUSIVE'));
  process.exitCode=1;
});
