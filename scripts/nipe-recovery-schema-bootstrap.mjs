/**
 * Nipe isolated recovery: QA-only SCHEMA bootstrap, not an archive restore.
 *
 * Default mode performs read-only preflight. --apply-schema-only copies definitions
 * from the dedicated synthetic QA template within the SAME QA Neon branch.
 * NEVER reads production, NEVER imports school records or objects, NEVER handles
 * the backup encryption secret, NEVER alters Cloudflare or the production Worker.
 *
 * Needs trusted, restricted QA-only PostgreSQL URLs supplied as environment
 * variables in an operator-controlled runtime. Never put them in GitHub secrets
 * for a publicly runnable workflow or in chat/logs.
 */
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export const QA=Object.freeze({
  project:'damp-bird-25634962',
  branch:'br-withered-mode-bezu6i5q',
  host:'ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech',
  template:'edusentia_tenant_template',
  destination:'edusentia_nipe_disaster_recovery_20261207'
});
const ALLOWED_QUERY=new Set(['sslmode','channel_binding']);
export class SafeRecoveryError extends Error {
  constructor(code){super(code);this.code=code;this.name='SafeRecoveryError';}
}
function refuse(code){throw new SafeRecoveryError(code);}

export function validateQaUrl(raw, database){
  if(typeof raw!=='string'||raw.length<35||raw.length>4000)refuse('QA_DATABASE_URL_INVALID');
  let url;
  try{url=new URL(raw);}catch{refuse('QA_DATABASE_URL_INVALID');}
  if(!['postgresql:','postgres:'].includes(url.protocol)||
     url.hostname!==QA.host||url.port&&url.port!=='5432'||
     decodeURIComponent(url.pathname)!=='/'+database||
     !url.username||!url.password||
     url.searchParams.get('sslmode')!=='require'||
     [...url.searchParams.keys()].some(k=>!ALLOWED_QUERY.has(k))||
     (url.searchParams.has('channel_binding')&&url.searchParams.get('channel_binding')!=='require')||
     url.hash||url.username.includes('%'))refuse('QA_CONNECTION_SCOPE_REFUSED');
  const user=decodeURIComponent(url.username);
  if(!/^[a-z][a-z0-9_]{2,60}$/.test(user)||url.password.length<8)refuse('QA_CONNECTION_SCOPE_REFUSED');
  return Object.freeze({host:QA.host,port:'5432',database,user,
    // These values remain in-process only. They are never passed in CLI args.
    password:decodeURIComponent(url.password)});
}

export function assertMode(argv,environment){
  if(argv.length!==1||!['--preflight','--apply-schema-only'].includes(argv[0]))
    refuse('QA_MODE_REFUSED');
  const apply=argv[0]==='--apply-schema-only';
  if(apply&&(
    environment.NIPE_QA_SCHEMA_CONFIRM!=='APPLY-SCHEMA-ONLY-TO-NIPE-QA'||
    environment.NIPE_QA_TARGET_PROJECT!==QA.project||
    environment.NIPE_QA_TARGET_BRANCH!==QA.branch))
    refuse('QA_EXPLICIT_CONFIRMATION_REQUIRED');
  return apply;
}

export function assertSourceTarget(source,target){
  if(source.database!==QA.template||target.database!==QA.destination||
     source.host!==QA.host||target.host!==QA.host||
     source.database===target.database)refuse('QA_SOURCE_TARGET_MISMATCH');
  return true;
}

export const TABLE_COUNT_SQL=`SELECT count(*)::integer FROM pg_class c JOIN pg_namespace n
 ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p')
 AND n.nspname NOT IN ('information_schema','pg_catalog')
 AND n.nspname NOT LIKE 'pg_%'`;

export function assertSchemaCounts({templateCount,destinationCount,phase='before'}){
  if(!Number.isSafeInteger(templateCount)||templateCount<280||templateCount>320)
    refuse('QA_TEMPLATE_SCHEMA_INCOMPLETE');
  if(!Number.isSafeInteger(destinationCount))refuse('QA_SCHEMA_READ_FAILED');
  if(phase==='before'&&destinationCount!==0)refuse('QA_DESTINATION_NOT_EMPTY');
  if(phase==='after'&&destinationCount!==templateCount)
    refuse('QA_RESTORED_SCHEMA_TABLE_COUNT_MISMATCH');
  return true;
}

export function childEnvironment(conn,base=process.env){
  const out={};
  // Never inherit PGHOST/PGOPTIONS/PGSERVICE/PGPASSFILE overrides or any
  // other connection environment variables from the calling shell.
  for(const name of ['PATH','Path','SystemRoot','WINDIR','HOME','USERPROFILE','TMP','TEMP','LANG'])
    if(base[name]!==undefined)out[name]=base[name];
  return {...out,PGPASSWORD:conn.password,PGSSLMODE:'require',PGCHANNELBINDING:'require',PGCONNECT_TIMEOUT:'15'};
}
export function pgArgs(conn){
  return ['--host',conn.host,'--port',conn.port,'--username',conn.user,
    '--dbname',conn.database,'--no-password'];
}
export function planCommands(source,target){
  assertSourceTarget(source,target);
  return {
    sourceCount:{exe:'psql',args:['--no-psqlrc','--no-align','--tuples-only','--quiet','--set=ON_ERROR_STOP=1',...pgArgs(source),'--command',TABLE_COUNT_SQL],env:childEnvironment(source)},
    targetCount:{exe:'psql',args:['--no-psqlrc','--no-align','--tuples-only','--quiet','--set=ON_ERROR_STOP=1',...pgArgs(target),'--command',TABLE_COUNT_SQL],env:childEnvironment(target)},
    dump:{exe:'pg_dump',args:[...pgArgs(source),'--schema-only','--no-owner','--no-privileges','--no-comments','--no-security-labels'],env:childEnvironment(source)},
    apply:{exe:'psql',args:[...pgArgs(target),'--no-psqlrc','--set=ON_ERROR_STOP=1','--set=VERBOSITY=sqlstate','--single-transaction','--file','-','--quiet'],env:childEnvironment(target)}
  };
}

export async function runScalar(spec,{spawnImpl=spawn}={}){
  return new Promise((resolve,reject)=>{
    const child=spawnImpl(spec.exe,spec.args,{env:spec.env,stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});
    let stdout='',stderr='';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.length>128000)child.kill();});
    // Do not print stderr: some clients may echo connection details.
    child.stderr.on('data',chunk=>{stderr+=chunk;if(stderr.length>128000)child.kill();});
    child.on('error',()=>reject(new SafeRecoveryError('QA_POSTGRES_CLIENT_UNAVAILABLE')));
    child.on('close',code=>code===0?resolve(stdout.trim()):reject(new SafeRecoveryError('QA_READ_ONLY_QUERY_FAILED')));
  });
}
// A failed pg_dump must never be streamed directly into an applying psql process.
// Collect only the schema (never data) in bounded private memory, wait for a
// confirmed successful dump exit, THEN open the destination write connection.
export async function collectVerifiedSchema(dumpSpec,{spawnImpl=spawn,maxSchemaBytes=64*1024*1024}={}){
  return new Promise((resolve,reject)=>{
    const child=spawnImpl(dumpSpec.exe,dumpSpec.args,{
      env:dumpSpec.env,stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true
    });
    let settled=false,size=0,stderrBytes=0;
    const chunks=[];
    const fail=code=>{
      if(settled)return;
      settled=true;child.kill();reject(new SafeRecoveryError(code));
    };
    child.stdout.on('data',chunk=>{
      if(settled)return;
      const piece=Buffer.from(chunk);size+=piece.length;
      if(size>maxSchemaBytes)return fail('QA_SCHEMA_DUMP_TOO_LARGE');
      chunks.push(piece);
    });
    // Never print stderr: it can include sensitive connection details.
    child.stderr.on('data',chunk=>{
      stderrBytes+=Buffer.byteLength(chunk);
      if(stderrBytes>128000)fail('QA_SCHEMA_DUMP_FAILED');
    });
    child.on('error',()=>fail('QA_POSTGRES_CLIENT_UNAVAILABLE'));
    child.on('close',code=>{
      if(settled)return;
      if(code!==0||size===0)return fail('QA_SCHEMA_DUMP_FAILED');
      const schema=Buffer.concat(chunks,size);
      // A schema export must not be able to switch to a different database or
      // invoke local shell commands through psql meta commands.
      if(/(^|\n)\\(?:connect|c|!|gexec|i|ir|include|o|out|setenv)\b/i.test(schema.toString('utf8')))
        return fail('QA_SCHEMA_META_COMMAND_REFUSED');
      settled=true;resolve(schema);
    });
  });
}
export const ATOMIC_EMPTY_DESTINATION_GUARD=`DO $nipe_recovery_guard$
BEGIN
 IF current_database() <> 'edusentia_nipe_disaster_recovery_20261207' THEN
   RAISE EXCEPTION 'wrong QA recovery destination';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema')
              AND n.nspname NOT LIKE 'pg_%') THEN
   RAISE EXCEPTION 'QA recovery destination is not empty';
 END IF;
END
$nipe_recovery_guard$;\n`;
// PostgreSQL psql supports VERBOSITY=sqlstate. Only a five-character
// SQLSTATE is returned to the operator, never the raw SQL / schema stderr.
export function classifyPsqlError(stderr){
  if(typeof stderr!=='string')return 'QA_SCHEMA_APPLY_FAILED';
  const matches=[...stderr.matchAll(/(?:ERROR|FATAL|PANIC):\s*([0-9A-Z]{5})\b/g)];
  if(!matches.length)return 'QA_SCHEMA_APPLY_FAILED';
  return 'QA_SCHEMA_APPLY_FAILED_SQLSTATE_'+matches.at(-1)[1];
}
export async function applyVerifiedSchema(applySpec,schema,{spawnImpl=spawn,postflightSql=''}={}){
  if(typeof postflightSql!=='string'||postflightSql.length>65536)refuse('QA_SCHEMA_POSTFLIGHT_INVALID');
  if(!Buffer.isBuffer(schema)||!schema.byteLength)refuse('QA_SCHEMA_DUMP_FAILED');
  return new Promise((resolve,reject)=>{
    const child=spawnImpl(applySpec.exe,applySpec.args,{
      env:applySpec.env,stdio:['pipe','ignore','pipe'],shell:false,windowsHide:true
    });
    let settled=false,stderrBytes=0,stderrTail='';
    const fail=code=>{
      if(settled)return;
      settled=true;child.kill();reject(new SafeRecoveryError(code));
    };
    child.stderr.on('data',chunk=>{
      stderrBytes+=Buffer.byteLength(chunk);
      // Keep only a small in-memory tail to extract a five-character SQLSTATE.
      // Never print schema SQL, connection details or the stderr message itself.
      stderrTail=(stderrTail+String(chunk)).slice(-16384);
      if(stderrBytes>128000)fail('QA_SCHEMA_APPLY_FAILED');
    });
    child.stdin.on('error',()=>fail('QA_SCHEMA_APPLY_FAILED'));
    child.on('error',()=>fail('QA_POSTGRES_CLIENT_UNAVAILABLE'));
    child.on('close',code=>{
      if(settled)return;
      if(code!==0)return fail(classifyPsqlError(stderrTail));
      settled=true;resolve();
    });
    // PostgreSQL 17 requires --file=- with --single-transaction for stdin.
    // psql --single-transaction applies the destination check and entire
    // schema in one transaction, rolling back on any SQL error.
    child.stdin.end(Buffer.concat([Buffer.from(ATOMIC_EMPTY_DESTINATION_GUARD),schema,
      Buffer.from('\n'+postflightSql)]));
  });
}
export async function pipeSchema(dumpSpec,applySpec,{spawnImpl=spawn,maxSchemaBytes}={}){
  const schema=await collectVerifiedSchema(dumpSpec,{spawnImpl,maxSchemaBytes});
  await applyVerifiedSchema(applySpec,schema,{spawnImpl});
}
export async function bootstrap({argv=process.argv.slice(2),env=process.env,scalar=runScalar,apply=pipeSchema}={}){
  const applyMode=assertMode(argv,env);
  const source=validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template);
  const target=validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination);
  const commands=planCommands(source,target);
  const templateCount=Number(await scalar(commands.sourceCount));
  const destinationCount=Number(await scalar(commands.targetCount));
  assertSchemaCounts({templateCount,destinationCount,phase:'before'});
  if(!applyMode)return {status:'READY_FOR_SCHEMA_ONLY',templateTables:templateCount,targetTables:destinationCount,productionTouched:false,schoolDataImported:false};
  await apply(commands.dump,commands.apply);
  const after=Number(await scalar(commands.targetCount));
  assertSchemaCounts({templateCount,destinationCount:after,phase:'after'});
  return {status:'SCHEMA_ONLY_INITIALIZED',templateTables:templateCount,targetTables:after,productionTouched:false,schoolDataImported:false};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  bootstrap().then(result=>{
    // Counts only; never output connection strings, keys, private records.
    process.stdout.write(JSON.stringify(result)+'\n');
  }).catch(error=>{
    process.stderr.write('NIPE_QA_BOOTSTRAP_REFUSED: '+String(error?.code||'UNKNOWN')+'\n');
    process.exitCode=1;
  });
}
