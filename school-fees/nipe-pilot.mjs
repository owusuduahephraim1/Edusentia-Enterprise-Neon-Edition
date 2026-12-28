import {productionNeonDatabaseUrl, PRODUCTION_BRANCH_ID, REQUIRED_ROLE} from '../scripts/sba-universal-neon-target.mjs';
import {spawnSync} from 'node:child_process';
import {createHash,createHmac} from 'node:crypto';
import {verifyBeneficiary} from './check-beneficiary.mjs';
import {school} from './momo.mjs';

const db='edusentia_nis_000001';
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)};
export async function prepare(e,tenant){
 const code='NIS-000001',name='Nipe International School';
 ensure(/^[0-9a-f-]{36}$/.test(tenant)&&/^[0-9]+$/.test(e.GITHUB_RUN_ID)&&/^[a-f0-9]{40}$/.test(e.GITHUB_SHA),'Invalid release scope');
 await verifyBeneficiary({...e,SCHOOL_MOMO_EXPECTED_CODE:code,SCHOOL_MOMO_EXPECTED_NAME:name,SCHOOL_MOMO_ROUTE_KIND:'personal_pilot'});
 const {wallet,subaccount,pilotHolder}=JSON.parse(e.SCHOOL_MOMO_BENEFICIARY);
 const route={id:tenant,name,code,wallet,subaccount,pilotHolder,current:true,approved:true};
 const SCHOOL_MOMO_ROUTES=JSON.stringify([route]);
 school({SCHOOL_MOMO_ROUTES},code);
 const digest=createHash('sha256').update(JSON.stringify(['pilot-v1',tenant,code,name,subaccount,wallet,pilotHolder])).digest('hex');
 const url=new URL(productionNeonDatabaseUrl(e.BOOTSTRAP_DATABASE_URL,db));
 // Only validated UUIDs, alphanumeric subaccount codes, hashes and run numbers enter SQL.
 // Resolve each approved account inside the school. Never publish its name or UUID.
 const sql=`BEGIN;
 SET LOCAL statement_timeout='15s';
 SET LOCAL lock_timeout='3s';
 DO $pilot$
 declare t uuid:='${tenant}'; a school_momo.approvals%rowtype;
 begin
 if (current_setting('neon.project_id'),current_setting('neon.branch_id'),current_setting('neon.compute_mode'),current_database(),current_user)
 is distinct from ('calm-grass-25059501','${PRODUCTION_BRANCH_ID}','primary','${db}'::name,'${REQUIRED_ROLE}'::name)
 or not exists(select from app.tenants where id=t and code='NIS-000001' and status='active')
 then raise exception 'Wrong target'; end if;
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 if exists(select from school_momo.approvals) or exists(select from school_momo.orders)
 or exists(select from school_momo.activation) or exists(select from school_momo.pilot_reviews)
 or has_table_privilege('edusentia_worker_runtime','school_momo.approvals','INSERT')
 then raise exception 'Unexpected pilot state'; end if;
 create table school_momo.pilot_evidence(
 id uuid primary key default gen_random_uuid(), source text not null, run_id bigint not null,
 source_commit text not null, recorded_at timestamptz not null default clock_timestamp());
 revoke all on school_momo.pilot_evidence from public,edusentia_worker_runtime;
 insert into school_momo.pilot_evidence(source,run_id,source_commit)
 values ('Owner-protected Nipe single-order pilot release. Separate accountant review and signer MFA pending.',${e.GITHUB_RUN_ID},'${e.GITHUB_SHA}') returning id into a.school_evidence;
 insert into school_momo.pilot_evidence(source,run_id,source_commit)
 values ('Paystack live subaccount GET matched. Eligibility verbally confirmed per owner.',${e.GITHUB_RUN_ID},'${e.GITHUB_SHA}') returning id into a.provider_evidence;
 select user_id into strict a.tester from app.tenant_memberships where tenant_id=t and status='active' and role::text='parent_guardian'
 and encode(sha256(convert_to(user_id::text,'UTF8')),'hex')='0df0407c5b5cd05e09c5b978435d6aa72c6c0e8695416d6c75e1de1b8142eeba';
 select user_id into strict a.school_signer from app.tenant_memberships where tenant_id=t and status='active' and role::text='system_admin'
 and encode(sha256(convert_to(user_id::text,'UTF8')),'hex')='e2da2d06fca0a83914dc1380a83ccd24b6a482028c2171d01c91d09bbd0d2bd8';
 select user_id into strict a.reviewer from app.tenant_memberships where tenant_id=t and status='active' and role::text='accountant'
 and encode(sha256(convert_to(user_id::text,'UTF8')),'hex')='c19d498758092e8c43ffe860f18af0f69aef6d3d2991c7b3bd85f4862fe32cca';
 insert into school_momo.approvals(tenant,destination,wallet_digest,personal_pilot,tester,school_signer,reviewer,school_evidence,provider_evidence,approved_at,expires_at)
 values(t,'${subaccount}','${digest}',true,a.tester,a.school_signer,a.reviewer,a.school_evidence,a.provider_evidence,now(),now()+interval '24 hours');
 if not exists(select from school_momo.destination_status where tenant=t and available and not reviewed and tester=a.tester)
 then raise exception 'Pilot check failed'; end if;
 end $pilot$;
 select 'ready';`;
 function apply(commit){
  const r=spawnSync('psql',['-XqAtw','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:sql+(commit?'COMMIT;':'ROLLBACK;'),encoding:'utf8',timeout:30000,
   env:{PATH:e.PATH,PGHOST:url.hostname,PGDATABASE:db,PGUSER:REQUIRED_ROLE,PGPASSWORD:decodeURIComponent(url.password),
   PGSSLMODE:'verify-full',PGSSLROOTCERT:'/etc/ssl/certs/ca-certificates.crt',PGCONNECT_TIMEOUT:'10'}});
  ensure(r.status===0&&r.stdout.trim()==='ready','Pilot '+(commit?'commit':'rehearsal')+' failed '+(r.stderr?.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1]||'connection'));
 }
 apply(false);
 return {secrets:{SCHOOL_MOMO_ROUTES,SCHOOL_MOMO_SECRET:e.SCHOOL_MOMO_SECRET,SCHOOL_MOMO_WEBHOOK_SECRET:e.SCHOOL_MOMO_WEBHOOK_SECRET},approve:()=>apply(true)};
}
export async function probe(key,revision,previous){
 if(previous!==undefined)ensure(/^[a-f0-9]{40}$/.test(previous)&&previous!==revision,'Invalid previous revision');
 ensure(/^[a-f0-9]{40}$/.test(revision),'Invalid webhook revision');
 const body=JSON.stringify({event:'charge.success',data:{reference:'nonpayment-probe'}});
 // Each POST may hit a different edge. An outdated response invalidates
 // the entire pair. Never add an Origin header or relax signature checks.
 let consecutive=0;
 for(let attempt=0;attempt<19;attempt++){
  const t=Math.floor(Date.now()/1000);
  const sig=createHmac('sha512',key).update(t+'.'+body).digest('hex');
  let stale=false;
  for(const [header,status] of [['invalid',401],['t='+t+',v1=whk_probe:'+sig,200]]){
   const r=await fetch('https://api.edusentia.com/api/school-fees/webhook',{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{'Content-Type':'application/json','Paystack-Signature':header},body});
   const data=await r.json().catch(()=>null);
   const source=r.headers.get('X-Edusentia-Fees-Revision');
   const label='School webhook probe failed '+(status===401?'invalid':'signed')+' HTTP '+r.status;
   if(!source&&r.status===403&&(data?.error?.code==='origin_denied'||data?.code==='origin_denied')){
    ensure(attempt<18,label+' prior Worker origin denied');
    stale=true;
    break;
   }
   if(previous&&source===previous){
    ensure(r.status===status&&(status===401||data?.received===true),label+' invalid prior response');
    ensure(attempt<18,label+' previous revision persisted');
    stale=true;
    break;
   }
   ensure(source===revision,label+' unexpected revision');
   ensure(r.status===status&&(status===401||data?.received===true),label+' current revision');
  }
  if(stale){
   consecutive=0;
   console.log('Previous Worker still serving. Rechecking the complete webhook pair.');
  }else if(++consecutive===2)return;
  if(attempt<18)await new Promise(resolve=>setTimeout(resolve,5000));
 }
 throw Error('School webhook probe failed to stabilize');
}
