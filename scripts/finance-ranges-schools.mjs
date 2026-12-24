import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {productionNeonDatabaseUrl} from './sba-universal-neon-target.mjs';
const check=(ok,why)=>{if(!ok)throw Error(why)};
const master='edusentia',template='edusentia_tenant_template';
const control=productionNeonDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL,master);
function sql(db,statement){
 const uri=new URL(control);uri.pathname='/'+db;
 const r=spawnSync('psql',[uri.toString(),'-XqAt','-v','ON_ERROR_STOP=1'],{input:statement+'\n',encoding:'utf8',timeout:60000});
 if(r.status!==0)throw Error('PROTECTED_SQL_'+(r.stderr?.match(/ERROR:  ([A-Z_]{5,})/)?.[1]||'FAILED')+'_'+(r.stderr?.match(/LINE (\d+)/)?.[1]||''));
 return r.stdout.trim();
}
const read=q=>sql(master,q);
function identity(db){
 check(sql(db,"select concat_ws('|',current_setting('neon.project_id'),current_setting('neon.branch_id'),current_setting('neon.compute_mode'),current_database(),current_user)")===
 'calm-grass-25059501|br-billowing-sun-b5jctvmk|primary|'+db+'|edusentia_runtime','IDENTITY');
}
const inventory=()=>read("select tenant_code,database_name from platform.tenant_control where database_state='isolated_ready' and status='active' order by tenant_code");
function install(db,code){
 identity(db);
 check(sql(db,"select coalesce(string_agg(code,','),'empty') from app.tenants")===(code||'empty'),'SCHOOL_MISMATCH');
 check(sql(db,"select count(*) from app.schema_migrations where version='0127_finance_rosters'")==='1','PREVIOUS_MIGRATION');
 const done=sql(db,"select count(*) from app.schema_migrations where version='0128_finance_ranges'")==='1';
 if(!done)check(sql(db,"select count(*) from pg_proc where (oid='public.finance_accounts_console(uuid,uuid,uuid)'::regprocedure and md5(prosrc)='8fc9c9cdc57d72f8c35ee82fbf7bb2af') or (oid='public.finance_save_fee_schedule(jsonb)'::regprocedure and md5(prosrc)='12bf0f1d295460473671a879c9d6bfde')")==='2','FINANCE_BASE_DRIFT');
 const grant=sql(db,"select has_schema_privilege(current_user,'public','create')")==='f';
 const wrap=op=>'SET LOCAL ROLE edusentia_provisioner; '+op+'; RESET ROLE;\n';
 const transaction="BEGIN; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='30s';\n"+
 (grant?wrap('GRANT CREATE ON SCHEMA public TO edusentia_runtime'):'')+
 (done?'':fs.readFileSync('release/database/reference-compat/0128_finance_ranges.sql','utf8'))+'\n'+
 (grant?wrap('REVOKE CREATE ON SCHEMA public FROM edusentia_runtime'):'')+
 `DO $$ BEGIN
 IF (SELECT count(*) FROM pg_proc WHERE oid IN ('public.finance_accounts_console(uuid,uuid,uuid)'::regprocedure,
   'public.finance_save_fee_schedule(jsonb)'::regprocedure)
   AND prosecdef AND has_function_privilege('edusentia_worker_runtime',oid,'EXECUTE')
   AND NOT has_function_privilege('public',oid,'EXECUTE') AND prosrc LIKE '%finance_require_access%'
   AND (prosrc LIKE '%students_by_year%' OR prosrc LIKE '%Class membership changed%'))<>2
 OR (SELECT count(*) FROM public.finance_fee_groups WHERE code in ('std_basic_1_6','std_basic_7_9','std_kg','std_nursery','std_creche') AND active)<>5
 OR (SELECT count(*) FROM pg_trigger WHERE tgname IN ('finance_new_range_enrolment','finance_link_range') AND tgenabled='O')<>2
 THEN RAISE EXCEPTION 'VERIFY_FINANCE_SCOPE'; END IF; END $$;`;
 sql(db,transaction+'ROLLBACK;');
 if(!done)sql(db,transaction+'COMMIT;');
 console.log('PASS: '+(code?'isolated school':'future school template')+' standard fee ranges and enrolment controls');
}
function lock(on){read("set role edusentia_provisioner; ALTER DATABASE edusentia_tenant_template WITH ALLOW_CONNECTIONS "+(on?'false':'true')+';')}
const locked=()=>read("select not datallowconn from pg_database where datname='edusentia_tenant_template'")==='t';
try{
 identity(master);check(locked(),'TEMPLATE_NOT_LOCKED');
 const rows=inventory();check(rows.length>0,'EMPTY_INVENTORY');
 const list=rows.split('\n').map(row=>row.split('|'));
 for(const [code,db] of list)check(/^[A-Z]{3}-[0-9]{6}$/.test(code)&&db==='edusentia_'+code.toLowerCase().replace('-','_'),'TARGET_MISMATCH');
 check(read("select count(*) from platform.tenant_control where database_state='creating'")==='0','PROVISIONING_BUSY');
 try{lock(false);install(template)}finally{lock(true);check(locked(),'CRITICAL_TEMPLATE_RELOCK')}
 for(const [code,db] of list)install(db,code);
 check(inventory()===rows&&locked(),'INVENTORY_OR_LOCK_CHANGED');
 console.log('PASS: template locked and '+list.length+' schools verified');
}catch(e){console.error('::error::'+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PROTECTED_MIGRATION_FAILED'));process.exitCode=1}
