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
function install(db,code,apply=false){
 identity(db);
 check(sql(db,"select coalesce(string_agg(code,','),'empty') from app.tenants")===(code||'empty'),'SCHOOL_MISMATCH');
 check(sql(db,"select count(*) from app.schema_migrations where version='0130_guardian_contacts'")==='1','PREVIOUS_MIGRATION');
 const done=sql(db,"select count(*) from app.schema_migrations where version='0131_term_sba'")==='1';
 const grant=sql(db,"select has_schema_privilege(current_user,'public','create')")==='f';
 const wrap=op=>'SET LOCAL ROLE edusentia_provisioner; '+op+'; RESET ROLE;\n';
 const transaction="BEGIN; SET LOCAL lock_timeout='4s'; SET LOCAL statement_timeout='30s';\n"+
 (grant?wrap('GRANT CREATE ON SCHEMA public TO edusentia_runtime'):'')+
 (done?'':fs.readFileSync('release/database/reference-compat/0131_term_sba.sql','utf8'))+'\n'+
 (grant?wrap('REVOKE CREATE ON SCHEMA public FROM edusentia_runtime'):'')+
 `DO $$ BEGIN
 IF NOT has_function_privilege('edusentia_worker_runtime','public.save_assessment_scheme(jsonb)','EXECUTE')
 OR has_function_privilege('edusentia_worker_runtime','public.save_assessment_scheme_core_0131(jsonb)','EXECUTE')
 OR has_function_privilege('public','public.save_assessment_scheme(jsonb)','EXECUTE')
 OR NOT public.term_sba_standard_0131(public.resolve_assessment_scheme(null,null,null,null))
 OR EXISTS(SELECT FROM public.sba_entry_scopes a JOIN public.terms t ON t.id=a.term_id
    WHERE a.scheme_id IS DISTINCT FROM public.resolve_assessment_scheme(a.class_id,a.subject_id,t.academic_year_id,t.id))
 THEN RAISE EXCEPTION 'VERIFY_SBA_POLICY'; END IF; END $$;`;
 sql(db,transaction+'ROLLBACK;');
 if(apply&&!done)sql(db,transaction+'COMMIT;');
 console.log('PASS: '+(code?'isolated school':'future school template')+' term SBA default, approval identities and permissions');
}
function lock(on){read("set role edusentia_provisioner; ALTER DATABASE edusentia_tenant_template WITH ALLOW_CONNECTIONS "+(on?'false':'true')+';')}
const locked=()=>read("select not datallowconn from pg_database where datname='edusentia_tenant_template'")==='t';
try{
 identity(master);check(locked(),'TEMPLATE_NOT_LOCKED');
 const rows=inventory();check(rows.length>0,'EMPTY_INVENTORY');
 const list=rows.split('\n').map(row=>row.split('|'));
 for(const [code,db] of list)check(/^[A-Z]{3}-[0-9]{6}$/.test(code)&&db==='edusentia_'+code.toLowerCase().replace('-','_'),'TARGET_MISMATCH');
 check(read("select count(*) from platform.tenant_control where database_state='creating'")==='0','PROVISIONING_BUSY');
 for(const [code,db] of list)install(db,code);
 try{lock(false);install(template,null,true)}finally{lock(true);check(locked(),'CRITICAL_TEMPLATE_RELOCK')}
 for(const [code,db] of list)install(db,code,true);
 check(inventory()===rows&&locked(),'INVENTORY_OR_LOCK_CHANGED');
 console.log('PASS: template locked and '+list.length+' schools verified');
}catch(e){console.error('::error::'+(/^[A-Z0-9_]+$/.test(e.message)?e.message:'PROTECTED_MIGRATION_FAILED'));process.exitCode=1}
