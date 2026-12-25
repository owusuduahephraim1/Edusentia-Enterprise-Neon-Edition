import test from 'node:test';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import assert from 'node:assert/strict';
import {QA,SafeRecoveryError,validateQaUrl,assertMode,assertSchemaCounts,
  planCommands,bootstrap,pipeSchema,applyVerifiedSchema,classifyPsqlError,ATOMIC_EMPTY_DESTINATION_GUARD} from '../scripts/nipe-recovery-schema-bootstrap.mjs';

const url=(db,host=QA.host)=>`postgresql://edusentia_owner:synthetic-test-pass-1234@${host}:5432/${db}?sslmode=require&channel_binding=require`;
const env={NIPE_QA_TEMPLATE_URL:url(QA.template),NIPE_QA_RECOVERY_URL:url(QA.destination)};
test('QA source and destination must match exact host and separate names',()=>{
 const s=validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),t=validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination);
 assert.equal(s.database,QA.template);
 assert.equal(t.database,QA.destination);
 assert.throws(()=>validateQaUrl(url(QA.destination),QA.template),SafeRecoveryError);
 assert.throws(()=>validateQaUrl(url('edusentia_nis_000001'),QA.template),SafeRecoveryError);
 assert.throws(()=>validateQaUrl(url(QA.template,'ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech'),QA.template),SafeRecoveryError);
 for(const bad of ['sslmode=disable','sslmode=require&hostaddr=127.0.0.1','sslmode=require&application_name=production'])
  assert.throws(()=>validateQaUrl(env.NIPE_QA_TEMPLATE_URL.replace('sslmode=require&channel_binding=require',bad),QA.template),SafeRecoveryError);
});
test('schema-only write requires an explicit independently scoped authorization',()=>{
 assert.equal(assertMode(['--preflight'],{}),false);
 assert.throws(()=>assertMode(['--apply-schema-only'],{}),/QA_EXPLICIT_CONFIRMATION_REQUIRED/);
 assert.throws(()=>assertMode(['--apply-schema-only'],{NIPE_QA_SCHEMA_CONFIRM:'APPLY-SCHEMA-ONLY-TO-NIPE-QA',NIPE_QA_TARGET_PROJECT:'wrong',NIPE_QA_TARGET_BRANCH:QA.branch}),/QA_EXPLICIT_CONFIRMATION_REQUIRED/);
 assert.equal(assertMode(['--apply-schema-only'],{NIPE_QA_SCHEMA_CONFIRM:'APPLY-SCHEMA-ONLY-TO-NIPE-QA',NIPE_QA_TARGET_PROJECT:QA.project,NIPE_QA_TARGET_BRANCH:QA.branch}),true);
 assert.throws(()=>assertMode(['--restore-production'],{}),/QA_MODE_REFUSED/);
});
test('refuses stale template or a nonempty recovery destination',()=>{
 assert.equal(assertSchemaCounts({templateCount:289,destinationCount:0}),true);
 assert.throws(()=>assertSchemaCounts({templateCount:12,destinationCount:0}),/QA_TEMPLATE_SCHEMA_INCOMPLETE/);
 assert.throws(()=>assertSchemaCounts({templateCount:289,destinationCount:1}),/QA_DESTINATION_NOT_EMPTY/);
 assert.throws(()=>assertSchemaCounts({templateCount:289,destinationCount:288,phase:'after'}),/QA_RESTORED_SCHEMA_TABLE_COUNT_MISMATCH/);
});
test('PostgreSQL subprocess arguments never include secrets or production connections',()=>{
 const c=planCommands(validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination));
 for(const spec of Object.values(c)){
  assert.equal(spec.args.some(a=>a.includes('synthetic-test-pass')) ,false);
  assert.equal(spec.args.some(a=>a.includes('edusentia_nis_000001')),false);
  assert.equal(spec.args.some(a=>a.includes('ep-green-night')),false);
  assert.equal(spec.env.PGSSLMODE,'require');
  assert.equal(spec.env.PGCHANNELBINDING,'require');
  assert.ok(spec.env.PGPASSWORD);
  assert.ok(!spec.env.PGHOST);
 }
 assert.ok(c.dump.args.includes('--schema-only'));
 assert.ok(c.dump.args.includes('--no-privileges'));
 assert.ok(c.apply.args.includes('--single-transaction'));
 assert.deepEqual(c.apply.args.slice(c.apply.args.indexOf('--file'),c.apply.args.indexOf('--file')+2),['--file','-']);
});
test('dry run executes only counts and never invokes pg_dump or psql writes',async()=>{
 const calls=[];
 const result=await bootstrap({argv:['--preflight'],env,
  scalar:async spec=>{calls.push(spec.exe);return calls.length===1?'289':'0';},
  apply:async()=>{throw Error('write attempted');}
 });
 assert.deepEqual(calls,['psql','psql']);
 assert.deepEqual(result,{status:'READY_FOR_SCHEMA_ONLY',templateTables:289,targetTables:0,productionTouched:false,schoolDataImported:false});
});
test('explicit schema-only run checks destination twice',async()=>{
 const calls=[];const approved={...env,NIPE_QA_SCHEMA_CONFIRM:'APPLY-SCHEMA-ONLY-TO-NIPE-QA',NIPE_QA_TARGET_PROJECT:QA.project,NIPE_QA_TARGET_BRANCH:QA.branch};
 const result=await bootstrap({argv:['--apply-schema-only'],env:approved,
  scalar:async spec=>{calls.push(spec.exe);return calls.length===1?'289':calls.length===2?'0':'289';},
  apply:async (dump,restore)=>{assert.equal(dump.exe,'pg_dump');assert.equal(restore.exe,'psql');calls.push('SCHEMA_ONLY');}
 });
 assert.deepEqual(calls,['psql','psql','SCHEMA_ONLY','psql']);
 assert.equal(result.status,'SCHEMA_ONLY_INITIALIZED');
 assert.equal(result.schoolDataImported,false);
});

function fakeChild(){
 const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
 child.stdin=new PassThrough();child.kill=()=>{};return child;
}
test('failed source dump cannot start destination psql or partially initialize schema',async()=>{
 const commands=planCommands(validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination));
 const started=[];
 const spawnImpl=(exe)=>{
   started.push(exe);const child=fakeChild();
   queueMicrotask(()=>{child.stdout.end('CREATE TABLE public.partial (id int);');child.emit('close',1);});
   return child;
 };
 await assert.rejects(()=>pipeSchema(commands.dump,commands.apply,{spawnImpl}),/QA_SCHEMA_DUMP_FAILED/);
 assert.deepEqual(started,['pg_dump']);
});
test('complete source schema is applied only after successful dump, with atomic empty-target guard',async()=>{
 const commands=planCommands(validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination));
 const started=[];let written='';
 const spawnImpl=exe=>{
   started.push(exe);const child=fakeChild();
   if(exe==='pg_dump')queueMicrotask(()=>{
     child.stdout.end('CREATE TABLE public.synthetic_only (id int);');child.emit('close',0);
   });
   else{
     child.stdin.on('data',chunk=>written+=chunk.toString());
     child.stdin.on('finish',()=>queueMicrotask(()=>child.emit('close',0)));
   }
   return child;
 };
 await pipeSchema(commands.dump,commands.apply,{spawnImpl});
 assert.deepEqual(started,['pg_dump','psql']);
 assert.ok(written.startsWith(ATOMIC_EMPTY_DESTINATION_GUARD));
 assert.match(written,/CREATE TABLE public.synthetic_only/);
 assert.ok(commands.apply.args.includes('--single-transaction'));
 assert.deepEqual(commands.apply.args.slice(commands.apply.args.indexOf('--file'),commands.apply.args.indexOf('--file')+2),['--file','-']);
});
test('source dump with unsafe psql meta command never starts target apply',async()=>{
 const commands=planCommands(validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination));
 const started=[];
 const spawnImpl=exe=>{
   started.push(exe);const child=fakeChild();
   queueMicrotask(()=>{child.stdout.end('\\connect edusentia_nis_000001\n');child.emit('close',0);});
   return child;
 };
 await assert.rejects(()=>pipeSchema(commands.dump,commands.apply,{spawnImpl}),/QA_SCHEMA_META_COMMAND_REFUSED/);
 assert.deepEqual(started,['pg_dump']);
});
test('oversized schema dump is rejected before destination connection is opened',async()=>{
 const commands=planCommands(validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination));
 const started=[];
 const spawnImpl=exe=>{
   started.push(exe);const child=fakeChild();
   queueMicrotask(()=>child.stdout.write('MORE THAN SIXTEEN BYTES'));
   return child;
 };
 await assert.rejects(()=>pipeSchema(commands.dump,commands.apply,{spawnImpl,maxSchemaBytes:16}),/QA_SCHEMA_DUMP_TOO_LARGE/);
 assert.deepEqual(started,['pg_dump']);
});

test('SQLSTATE classifier emits only the code, never stderr SQL or credential material',()=>{
 const secret='database-password-must-not-be-returned';
 const error='psql:<stdin>:237: ERROR: 42703\\nSQL statement: '+secret;
 assert.equal(classifyPsqlError(error),'QA_SCHEMA_APPLY_FAILED_SQLSTATE_42703');
 assert.equal(classifyPsqlError('connection failure '+secret),'QA_SCHEMA_APPLY_FAILED');
 assert.equal(classifyPsqlError(null),'QA_SCHEMA_APPLY_FAILED');
});
test('failed atomic schema import produces sanitized SQLSTATE without disclosing stderr',async()=>{
 const commands=planCommands(validateQaUrl(env.NIPE_QA_TEMPLATE_URL,QA.template),
    validateQaUrl(env.NIPE_QA_RECOVERY_URL,QA.destination));
 assert.ok(commands.apply.args.includes('--set=VERBOSITY=sqlstate'));
 const spawnImpl=(exe,args)=>{
  assert.equal(exe,'psql');
  const child=fakeChild();
  child.stdin.on('finish',()=>queueMicrotask(()=>{
   child.stderr.write('psql:<stdin>:318: ERROR: 42P07\\npassword=example-secret-is-never-logged');
   child.emit('close',3);
  }));
  return child;
 };
 await assert.rejects(
  ()=>applyVerifiedSchema(commands.apply,Buffer.from('CREATE TABLE public.sample (id int);'),{spawnImpl}),
  error=>error instanceof SafeRecoveryError &&
    error.code==='QA_SCHEMA_APPLY_FAILED_SQLSTATE_42P07' &&
    !error.message.includes('password=') && !error.message.includes('sample')
 );
});
