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
const inventory=()=>read("select tenant_code,database_name from platform.tenant_control where database_state='isolated_ready' order by tenant_code");
function install(db,code){
 identity(db);
 check(sql(db,"select coalesce(string_agg(code,','),'empty') from app.tenants")===(code||'empty'),'SCHOOL_MISMATCH');
 check(sql(db,"select count(*) from app.schema_migrations where version='0124_family_portal'")==='1','PREVIOUS_MIGRATION');
 const done=sql(db,"select count(*) from app.schema_migrations where version='0125_family_documents'")==='1';
 const grant=sql(db,"select has_schema_privilege(current_user,'public','create')")==='f';
 const wrap=op=>'SET LOCAL ROLE edusentia_provisioner; '+op+'; RESET ROLE;\n';
 const transaction="BEGIN; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='30s';\n"+
 (grant?wrap('GRANT CREATE ON SCHEMA public TO edusentia_runtime'):'')+
 (done?'':fs.readFileSync('release/database/reference-compat/0125_family_documents.sql','utf8'))+'\n'+
 (grant?wrap('REVOKE CREATE ON SCHEMA public FROM edusentia_runtime'):'')+
 `DO $$ BEGIN
 IF NOT has_function_privilege('edusentia_worker_runtime','public.guardian_workspace(text,jsonb)','EXECUTE')
 OR has_function_privilege('public','public.guardian_workspace(text,jsonb)','EXECUTE')
 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.guardian_workspace(text,jsonb)'::regprocedure
   AND prosecdef AND prosrc LIKE '%school_closures%' AND prosrc LIKE '%a.enrollment_id=e.id%' AND prosrc LIKE '%tt.id=b.teacher_id%' AND prosrc LIKE '%school.email%'
   AND prosrc LIKE '%g.auth_user_id=uid AND g.can_view_reports%' AND prosrc LIKE '%app.personal_mfa%')
 OR NOT has_function_privilege('edusentia_worker_runtime','public.finance_portal_report_detail(uuid)','EXECUTE')
 OR has_function_privilege('public','public.finance_portal_report_detail(uuid)','EXECUTE')
 OR NOT EXISTS (SELECT FROM pg_proc WHERE oid='public.finance_portal_report_detail(uuid)'::regprocedure
   AND prosecdef AND prosrc LIKE '%can_view_report_pdf(target_report_id)%' AND prosrc LIKE '%rp.revoked_at is null%'
   AND prosrc LIKE '%auth_user_id=auth.uid() and can_view_reports%' AND prosrc LIKE '%r.conduct%')
 THEN RAISE EXCEPTION 'VERIFY_GUARDIAN_SCOPE'; END IF; END $$;`;
 sql(db,transaction+'ROLLBACK;');
 if(!done)sql(db,transaction+'COMMIT;');
 console.log('PASS: '+(code?'isolated school':'future school template')+' guardian report, register and privilege checks');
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
