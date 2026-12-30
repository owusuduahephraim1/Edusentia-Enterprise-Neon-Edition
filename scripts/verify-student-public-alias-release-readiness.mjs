// Read-only, production identity-bound gate for short student admissions.
// Runs AFTER the locked tenant template and all tenant databases are migrated,
// BEFORE the changed Worker is served. Never prints connection strings.
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {validateProductionConnection} from "./verify-teacher-production-readiness.mjs";
function query(url,sql){
  try{return execFileSync("psql",[url.toString(),"-XAt","-v","ON_ERROR_STOP=1","-c",sql],
    {encoding:"utf8",timeout:60000,stdio:["ignore","pipe","pipe"]}).trim();}
  catch{throw Error("Short student code release gate SQL verification failed");}
}
export function verifyStudentAliasRelease({bootstrapUrl,run=query}){
  const master=validateProductionConnection(bootstrapUrl);
  const identity=run(master,`select (current_database()='edusentia' and current_user='edusentia_runtime'
    and exists(select 1 from platform.tenant_control where tenant_code='NIS-000001'
      and database_name='edusentia_nis_000001' and status='active'
      and database_state='isolated_ready' and public_school_code='NIS26'))::int`);
  if(identity!=="1")throw Error("Canonical production/Nipe master identity changed");
  if(run(master,`select count(*)::int from pg_database
    where datname='edusentia_tenant_template' and not datallowconn`)!=="1")
    throw Error("Tenant template must be locked before Worker deploy");
  const tenants=run(master,`select tenant_code||'|'||database_name||'|'||coalesce(public_school_code,'')
     from platform.tenant_control
     where database_state='isolated_ready'
     order by tenant_code`).split("\n").filter(Boolean);
  if(!tenants.length)throw Error("No isolated-ready school databases");
  const databases=[];
  for(const row of tenants){
    const parts=row.split("|");
    if(parts.length!==3)throw Error("Unexpected school control-plane metadata");
    const [canonical,name,publicCode]=parts;
    if(!/^[A-Z]{3}-[0-9]{6}$/.test(canonical)||
       !/^edusentia_[a-z0-9_]{3,50}$/.test(name)||
       name==="edusentia_tenant_template"||
       (publicCode!==""&&!/^[A-Z]{3}[0-9]{2}(?:-[0-9]{2,6})?$/.test(publicCode)))
      throw Error("Unexpected isolated school database or public identity");
    databases.push(name);
    const t=new URL(master);t.pathname="/"+name;
    const approvedShortCode=canonical==="NIS-000001"||publicCode===""?"null":"'"+publicCode+"'";
    const nipe=canonical==="NIS-000001"?
      `and (select count(*) from public.school_settings
            where tenant_code='NIS-000001' and public_school_code is null)=1
         and exists(select from app.tenants where code='NIS-000001' and settings->>'display_school_code'='NIS26')`:"";
    const result=run(t,`select (
      current_database()='${name}' and current_user='edusentia_runtime'
      and (select count(*) from app.schema_migrations where version='0102_permanent_student_public_aliases')=1
      and (select count(*) from app.schema_migrations where version='0103_student_public_alias_backup_restore')=1
      and (select count(*) from app.schema_migrations where version='0104_student_public_alias_release_integrity')=1
      and has_function_privilege('edusentia_worker_runtime',
         'public.school_restore_apply_student_public_alias_table(uuid,text,jsonb)','EXECUTE')
      and position('student_public_aliases' in
        pg_get_functiondef('public.backup_worker_read_batch(uuid,jsonb)'::regprocedure))>0
      and to_regclass('public.student_public_aliases') is not null
      and to_regclass('public.student_public_alias_sequences') is not null
      and exists(select 1 from information_schema.columns where table_schema='public'
        and table_name='school_settings' and column_name='public_school_code')
      and (select count(*) from pg_trigger where tgrelid='public.enrollments'::regclass
         and tgname='allocate_student_public_alias_on_enrollment' and not tgisinternal)=1
      and (select count(*) from pg_trigger where tgrelid='public.student_public_aliases'::regclass
         and tgname='student_public_alias_immutable' and not tgisinternal)=1
      and (select count(*) from pg_trigger where tgrelid='public.school_settings'::regclass
         and tgname='student_public_school_code_immutable' and not tgisinternal)=1
      and has_function_privilege('edusentia_worker_runtime',
         'public.search_students_public_v1(text,uuid,public.student_status,text,integer,integer)','EXECUTE')
      and has_function_privilege('edusentia_worker_runtime',
         'public.get_student_record_public_v1(uuid)','EXECUTE')
      and has_function_privilege('edusentia_worker_runtime',
         'app.configure_student_public_school_code(text,text)','EXECUTE')
      and not has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','INSERT')
      and not has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','UPDATE')
      and not has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','DELETE')
      -- The restricted maintenance role receives only an attested Boolean.
      -- Raw alias tables remain private, even when owned by a different role.
      and has_function_privilege('edusentia_runtime',
         'app.verify_student_public_alias_release_integrity(text,text)','EXECUTE')
      and not has_function_privilege('edusentia_worker_runtime',
         'app.verify_student_public_alias_release_integrity(text,text)','EXECUTE')
      and not has_table_privilege('edusentia_worker_runtime',
         'public.student_public_aliases','SELECT')
      and app.verify_student_public_alias_release_integrity('${canonical}',${approvedShortCode})
      ${nipe}
    )::int`);
    if(result!=="1")throw Error("Short admission schema or Nipe baseline missing from a tenant");
  }
  return {checked:databases.length,approved:true};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const r=verifyStudentAliasRelease({bootstrapUrl:process.env.NEON_PRODUCTION_MASTER_URL||""});
  console.log("Short admissions readiness: passed for "+r.checked+" isolated databases.");
}