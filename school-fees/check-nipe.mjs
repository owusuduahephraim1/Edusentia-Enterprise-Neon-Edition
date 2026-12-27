// Protected, read-only readiness check. Never run the migration body.
import {productionNeonDatabaseUrl, PRODUCTION_BRANCH_ID, REQUIRED_ROLE} from '../scripts/sba-universal-neon-target.mjs';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const source=readFileSync(new URL('./install.sql',import.meta.url),'utf8');
if(createHash('sha256').update(source).digest('hex')!=='12c1fd8ad501129a545d1327b63eaadf4c085617cbaf9c59f0de05903ab886e1')
 throw Error('Re-review changed installer before checking production');
const end='end $preflight$;';
if(!source.includes(end+'\ncreate schema school_momo;'))throw Error('Preflight boundary changed');
const preflight=source.slice(0,source.indexOf(end)+end.length);
if(process.argv[2]==='--validate'){
 console.log('PASS reviewed preflight boundary');
 process.exit(0);
}
const school='edusentia_nis_000001';
function check(db,statement,stage){
 const u=new URL(productionNeonDatabaseUrl(process.env.BOOTSTRAP_DATABASE_URL,db));
 const input=`BEGIN READ ONLY;
 SET LOCAL statement_timeout='12s';
 SET LOCAL lock_timeout='2s';
 DO $identity$ BEGIN
 IF (current_setting('neon.project_id'),current_setting('neon.branch_id'),current_setting('neon.compute_mode'),current_database(),current_user)
 IS DISTINCT FROM ('calm-grass-25059501','${PRODUCTION_BRANCH_ID}','primary','${db}'::name,'${REQUIRED_ROLE}'::name)
 THEN RAISE EXCEPTION 'Identity mismatch'; END IF;
 END $identity$;
 ${statement}
 ROLLBACK;`;
 const r=spawnSync('psql',['-XqAtw','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8',timeout:30000,
  env:{PATH:process.env.PATH,PGHOST:u.hostname,PGDATABASE:db,PGUSER:REQUIRED_ROLE,
    PGPASSWORD:decodeURIComponent(u.password),PGSSLMODE:'verify-full',PGSSLROOTCERT:'/etc/ssl/certs/ca-certificates.crt',PGCONNECT_TIMEOUT:'10'}});
 if(r.status!==0||r.stdout.trim()!=='ready')throw Error('Read-only check failed at '+stage);
 console.log('PASS '+stage);
}
check('edusentia',`select 'ready' from platform.tenant_control where tenant_code='NIS-000001'
 and database_name='${school}' and database_state='isolated_ready' and status='active';`,'school registry');
check(school,`do $scope$ begin
 perform set_config('fees.expected_tenant',(select id::text from app.tenants where code='NIS-000001' and status='active'),true);
 end $scope$;
 ${preflight}
 select 'ready';`,'isolated school and ledger preflight');
