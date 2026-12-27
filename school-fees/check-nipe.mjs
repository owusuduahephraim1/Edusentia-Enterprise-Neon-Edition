// Default to read-only. Only the dedicated owner-protected job may install.
import {productionNeonDatabaseUrl, PRODUCTION_BRANCH_ID, REQUIRED_ROLE} from '../scripts/sba-universal-neon-target.mjs';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source=readFileSync(new URL('./install.sql',import.meta.url),'utf8');
if(createHash('sha256').update(source).digest('hex')!=='0f9e3217da21c60db1b2d0f51fa1d67492066e9946dde80d0db199639b8ce682')
 throw Error('Re-review changed installer before checking production');
const end='end $preflight$;';
if(!source.includes(end+'\n-- Only a reviewed,'))throw Error('Preflight boundary changed');
const preflight=source.slice(0,source.indexOf(end)+end.length);
if(process.argv[2]==='--validate'){
 console.log('PASS reviewed preflight boundary');
 process.exit(0);
}
const school='edusentia_nis_000001';
function check(db,statement,stage,mode='read'){
 if(mode!=='read'&&db!==school)throw Error('Installation target mismatch');
 const u=new URL(productionNeonDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL,db));
 const input=`BEGIN ${mode==='read'?'READ ONLY':'READ WRITE'};
 SET LOCAL statement_timeout='12s';
 SET LOCAL lock_timeout='2s';
 DO $identity$ BEGIN
 IF (current_setting('neon.project_id'),current_setting('neon.branch_id'),current_setting('neon.compute_mode'),current_database(),current_user)
 IS DISTINCT FROM ('calm-grass-25059501','${PRODUCTION_BRANCH_ID}','primary','${db}'::name,'${REQUIRED_ROLE}'::name)
 THEN RAISE EXCEPTION 'Identity mismatch'; END IF;
 END $identity$;
 ${statement}
 ${mode==="commit"?"COMMIT":"ROLLBACK"};`;
 const r=spawnSync('psql',['-XqAtw','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose'],{input,encoding:'utf8',timeout:30000,
  env:{PATH:process.env.PATH,PGHOST:u.hostname,PGDATABASE:db,PGUSER:REQUIRED_ROLE,
    PGPASSWORD:decodeURIComponent(u.password),PGSSLMODE:'verify-full',PGSSLROOTCERT:'/etc/ssl/certs/ca-certificates.crt',PGCONNECT_TIMEOUT:'10'}});
 if(r.status!==0||r.stdout.trim()!=='ready'){
  const state=r.stderr?.match(/ERROR:\s+([0-9A-Z]{5}):/)?.[1];
  const reason=['Wrong school','School payment installer permissions incomplete',
   'School payment installation already running','Missing or inaccessible payment dependency',
   'Identity mismatch','Owner provisioning unavailable','Existing schema requires review']
   .find(label=>r.stderr?.includes(label));
  throw Error([stage,reason||'check failed',state||'no SQL state'].join(' / '));
 }
 console.log('PASS '+stage);
}
check('edusentia',`select 'ready' from platform.tenant_control where tenant_code='NIS-000001'
 and database_name='${school}' and database_state='isolated_ready' and status='active';`,'school registry');
check(school,`do $scope$ begin
 perform set_config('fees.expected_tenant',(select id::text from app.tenants where code='NIS-000001' and status='active'),true);
 end $scope$;
 ${preflight}
 select 'ready';`,'isolated school and ledger preflight');
if(process.argv[2]==='--install-disabled'){
 if(process.env.GITHUB_REPOSITORY!=='owusuduahephraim1/Edusentia-Enterprise-Neon-Edition'||
    process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||
    process.env.GITHUB_WORKFLOW!=='Nipe school fees disabled installation'||
    process.env.GITHUB_ACTOR!=='owusuduahephraim1')throw Error('Protected release required');
 const disabled=`do $verify$ begin
 if exists(select from school_momo.approvals) or exists(select from school_momo.activation)
    or exists(select from school_momo.pilot_reviews) or exists(select from school_momo.orders)
    or exists(select from school_momo.cases)
    or has_schema_privilege('edusentia_worker_runtime','school_momo','CREATE')
    or has_table_privilege('edusentia_worker_runtime','school_momo.pilot_reviews','INSERT')
    or not has_function_privilege('edusentia_worker_runtime','school_momo.net_report(uuid,jsonb)','EXECUTE')
 then raise exception 'Unsafe activation state'; end if;
 end $verify$;
 select 'ready';`;
 const install=`do $target$ begin
   if to_regnamespace('school_momo') is null then raise exception 'Owner provisioning unavailable'; end if;
   perform set_config('fees.expected_tenant',(select id::text from app.tenants where code='NIS-000001' and status='active'),true);
 end $target$;
 ${source}
 ${disabled}`;
 check(school,install,'installation rollback rehearsal','rehearse');
 check(school,install,'disabled installation','commit');
 check(school,disabled,'independent post-commit check');
}else{
check(school,`do $owner$ begin
 if to_regnamespace('school_momo') is not null then raise exception 'Existing schema requires review'; end if;
 if not exists(select from pg_database d join pg_roles r on r.oid=d.datdba
    where d.datname=current_database() and r.rolname='edusentia_provisioner_login'
    and r.rolcanlogin and has_database_privilege(r.oid,d.oid,'CREATE'))
    or has_database_privilege('edusentia_worker_runtime',current_database(),'CREATE')
 then raise exception 'Owner provisioning unavailable'; end if;
 end $owner$;
 select 'ready';`,'database owner schema capability');
console.log('Read-only checks complete. Separate owner provisioning required before installation.');
}
