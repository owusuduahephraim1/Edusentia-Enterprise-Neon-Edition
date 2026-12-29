import {productionNeonDatabaseUrl,PRODUCTION_BRANCH_ID,REQUIRED_ROLE} from './sba-universal-neon-target.mjs';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const db='edusentia_nis_000001';
const url=new URL(productionNeonDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL,db));
const source=readFileSync(new URL('../school-fees/settlements/review.sql',import.meta.url),'utf8');
const stamp='review:'+createHash('sha256').update(source).digest('hex');
const before=`BEGIN;
set local statement_timeout='15s';
set local lock_timeout='3s';
do $$declare t uuid;begin
 if (current_setting('neon.project_id'),current_setting('neon.branch_id'),current_setting('neon.compute_mode'),current_database(),current_user)
 is distinct from ('calm-grass-25059501','${PRODUCTION_BRANCH_ID}','primary','${db}'::name,'${REQUIRED_ROLE}'::name)
 then raise exception 'Wrong target';end if;
 select id into strict t from app.tenants where code='NIS-000001' and status='active';
 perform pg_advisory_xact_lock(hashtextextended('wallet:'||t::text,0));
 perform set_config('fees.expected_tenant',t::text,true);
end $$;
select to_regclass('school_momo.payout_reviews') is null as needs_install
\\gset
\\if :needs_install
${source}
comment on table school_momo.payout_reviews is '${stamp}';
\\endif
do $$begin
 if obj_description('school_momo.payout_reviews'::regclass,'pg_class') is distinct from '${stamp}'
 or has_table_privilege('edusentia_worker_runtime','school_momo.payout_reviews','INSERT,UPDATE,DELETE,SELECT')
 or not has_function_privilege('edusentia_worker_runtime','school_momo.review_payout(uuid,text,text,uuid,text,text,text,bigint,text)','EXECUTE')
 then raise exception 'Review installation mismatch';end if;
end $$;
select 'ready';`;
for(const finish of ['ROLLBACK','COMMIT']){
 const r=spawnSync('psql',['-XqAtw','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input:before+'\n'+finish+';',encoding:'utf8',timeout:30000,
  env:{PATH:process.env.PATH,PGHOST:url.hostname,PGDATABASE:db,PGUSER:REQUIRED_ROLE,PGPASSWORD:decodeURIComponent(url.password),
   PGSSLMODE:'verify-full',PGSSLROOTCERT:'/etc/ssl/certs/ca-certificates.crt',PGCONNECT_TIMEOUT:'10'}});
 if(r.status!==0||r.stdout.trim()!=='ready')throw Error('Review installation blocked '+(r.stderr?.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1]||'connection'));
 console.log('PASS payout review schema '+finish);
}
