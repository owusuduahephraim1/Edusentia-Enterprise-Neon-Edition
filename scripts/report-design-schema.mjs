import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {productionNeonDatabaseUrl} from './sba-universal-neon-target.mjs';
const check=(ok,why)=>{if(!ok)throw Error(why)};
const files=["database/reference-compat/0110_smart_reminder_preview.sql","database/reference-compat/0111_smart_push_optin_devices.sql","database/reference-compat/0112_smart_push_fcm_dispatch.sql","database/reference-compat/0113_smart_reminder_deadlines.sql"];
const migrations=files.map(f=>fs.readFileSync('source/'+f,'utf8').replace(/^BEGIN;\s*$/m,'').replace(/^COMMIT;\s*$/m,''));
const versions=files.map(f=>f.split('/').pop().slice(0,-4));
const names=versions.map(v=>"'"+v+"'").join(',');
const patch=migrations[2].match(/CREATE FUNCTION public\.smart_push_(?:claim_due|revalidate)\([\s\S]*?END \$func\$;/g)
 .join('\n').replaceAll('CREATE FUNCTION','CREATE OR REPLACE FUNCTION')
 .replaceAll('s.revoked_at IS NULL','s.revoked_at IS NULL AND s.assurance_level>=2 AND s.expires_at>now()')
 .replace('LIMIT least(v_limit*8,192)','');
check(patch.split('s.assurance_level>=2').length===3&&!patch.includes('LIMIT least('),'SESSION_PATCH');
check(migrations.every(m=>!/^BEGIN;|^COMMIT;/m.test(m)),'TRANSACTION_BOUNDARY');
if(process.argv[2]==='test'){console.log('PASS: four pinned migrations, MFA and expiry on claim and revalidation');process.exit(0)}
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
const inventory=()=>read("select tenant_code,database_name from platform.tenant_control where database_state='isolated_ready' order by tenant_code");
const state="select count(*) from app.schema_migrations where version in ("+names+")";
const attest="select count(*) from pg_class where oid in ('public.smart_push_devices'::regclass,'public.smart_push_deliveries'::regclass) and relrowsecurity and not has_table_privilege('edusentia_worker_runtime',oid,'SELECT')";
function install(db,code){
 identity(db);
 check(sql(db,"select coalesce(string_agg(code,','),'empty') from app.tenants")===(code||'empty'),'SCHOOL_MISMATCH');
 const count=sql(db,state);
 check(count==='4','PARTIAL_INSTALL');
 const grant=sql(db,"select has_schema_privilege(current_user,'public','create')")==='f';
 const wrap=op=>'SET LOCAL ROLE edusentia_provisioner; '+op+'; RESET ROLE;\n';
 const transaction="BEGIN; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='30s';\n"+
 (grant?wrap('GRANT CREATE ON SCHEMA public TO edusentia_runtime'):'')+
 (sql(db,"select count(*) from app.schema_migrations where version='0114_family_alerts'")==='0'?fs.readFileSync("release/database/reference-compat/0114_family_alerts.sql","utf8"):"")+'\n'+
 (sql(db,"select count(*) from app.schema_migrations where version='0115_guardian_workspace'")==='0'?fs.readFileSync("release/database/reference-compat/0115_guardian_workspace.sql","utf8"):"")+'\n'+
 (sql(db,"select count(*) from app.schema_migrations where version='0116_school_release'")==='0'?fs.readFileSync("release/database/reference-compat/0116_school_release.sql","utf8"):"")+'\n'+
 (sql(db,"select count(*) from app.schema_migrations where version='0117_sba_intervention'")==='0'?fs.readFileSync("release/database/reference-compat/0117_sba_intervention.sql","utf8"):"")+'\n'+
 (sql(db,"select count(*) from app.schema_migrations where version='0118_archive_records'")==='0'?fs.readFileSync("release/database/reference-compat/0118_archive_records.sql","utf8"):"")+'\n'+
 (sql(db,"select count(*) from app.schema_migrations where version='0119_report_design'")==='0'?fs.readFileSync("release/database/reference-compat/0119_report_design.sql","utf8"):"")+'\n'+
 (grant?wrap('REVOKE CREATE ON SCHEMA public FROM edusentia_runtime'):'')+
 "DO $$ BEGIN IF ("+state+")<>4 OR ("+attest+")<>2 THEN RAISE EXCEPTION 'UNSAFE_TABLES'; END IF; END $$;\n";
 const verify="select has_function_privilege('edusentia_worker_runtime','public.retire_report_design(text,text,integer,boolean)','EXECUTE') and not has_table_privilege('edusentia_worker_runtime','public.report_design_removals','SELECT') and has_function_privilege('edusentia_worker_runtime','public.archive_records(text,jsonb)','EXECUTE') and not has_function_privilege('edusentia_worker_runtime','public.archive_capture(uuid,text,uuid)','EXECUTE') and not has_table_privilege('edusentia_worker_runtime','public.academic_archive','SELECT') and (select count(*)=4 from pg_proc where pronamespace='public'::regnamespace and proname in ('backup_worker_read_table','backup_worker_read_batch','school_restore_clear_operational_data','school_restore_apply_table') and prosrc like '%academic_archive%')";
 check(sql(db,transaction+verify+';ROLLBACK;').endsWith('t'),'ARCHIVE_PREFLIGHT');
 sql(db,transaction+'COMMIT;');
 check(sql(db,verify)==='t','ARCHIVE_GRANTS');
 check(sql(db,"select has_function_privilege('edusentia_worker_runtime','public.school_report_release(uuid,text)','EXECUTE') and exists(select from pg_proc where oid='public.sba_workspace(text,jsonb)'::regprocedure and prosrc like '%intervention_start%') and not has_function_privilege('edusentia_worker_runtime','public.sba_workspace_core_0117(text,jsonb)','EXECUTE') and not has_table_privilege('edusentia_worker_runtime','public.sba_interventions','SELECT') and (select relrowsecurity from pg_class where oid='public.sba_interventions'::regclass)")==='t','ADMIN_INTERVENTION_MISSING');
 check(sql(db,"select has_function_privilege('edusentia_worker_runtime','public.guardian_workspace(text,jsonb)','EXECUTE')")==='t','WORKSPACE_MISSING');
 check(sql(db,"select count(*) from pg_class where oid in ('public.family_alerts'::regclass,'public.family_settings'::regclass,'public.family_delivery'::regclass) and relrowsecurity and not has_table_privilege('edusentia_worker_runtime',oid,'SELECT')")==='3','FAMILY_RLS');
 check(sql(db,state)==='4'&&sql(db,attest)==='2','VERIFY_TABLES');
 check(sql(db,"select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('smart_push_claim_due','smart_push_revalidate') and prosrc like '%s.assurance_level>=2%' and prosrc like '%s.expires_at>now()%' and prosecdef") ==='2','VERIFY_MFA');
 console.log('PASS: '+(code?'isolated school':'future school template')+' transaction, migrations, RLS, restricted tables, MFA and expiry');
}
function lock(on){read("set role edusentia_provisioner; ALTER DATABASE edusentia_tenant_template WITH ALLOW_CONNECTIONS "+(on?'false':'true')+';')}
const locked=()=>read("select not datallowconn from pg_database where datname='edusentia_tenant_template'")==='t';
try{
 identity(master);check(locked(),'TEMPLATE_NOT_LOCKED');
 const rows=inventory();check(rows.includes('NIS-000001|edusentia_nis_000001'),'NIPE_MISSING');
 const list=rows.split('\n').map(row=>row.split('|'));
 for(const [code,db] of list)check(/^[A-Z]{3}-[0-9]{6}$/.test(code)&&db==='edusentia_'+code.toLowerCase().replace('-','_'),'TARGET_MISMATCH');
 check(read("select count(*) from platform.tenant_control where database_state='creating'")==='0','PROVISIONING_BUSY');
 try{lock(false);install(template)}finally{lock(true);check(locked(),'CRITICAL_TEMPLATE_RELOCK')}
 for(const [code,db] of list)install(db,code);
 check(inventory()===rows&&locked(),'INVENTORY_OR_LOCK_CHANGED');
 console.log('PASS: template locked and '+list.length+' schools verified');
}catch(e){console.error('::error::'+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PROTECTED_MIGRATION_FAILED'));process.exitCode=1}
