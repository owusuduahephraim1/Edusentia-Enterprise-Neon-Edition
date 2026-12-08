import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {
 SYNTHE_QA,SOURCE_METADATA_SQL,TARGET_METADATA_SQL,POSTFLIGHT_SQL,
 buildSyntheticPlan,assertSourceCatalog,assertTargetCatalog,assertSyntheticMode,
 bootstrapSynthetic
} from '../scripts/nipe-qa-synthetic-schema-bootstrap.mjs';
import {QA,validateQaUrl,SafeRecoveryError,applyVerifiedSchema}
 from '../scripts/nipe-recovery-schema-bootstrap.mjs';
import {SOURCE,TARGET,EXPECTED} from '../scripts/nipe-qa-schema-candidate.mjs';

const url=db=>'postgresql://edusentia_owner:synthetic-only-password@'+QA.host+
 ':5432/'+db+'?sslmode=require&channel_binding=require';
const environment=Object.freeze({
 NIPE_QA_SYNTHETIC_SOURCE_URL:url(SOURCE.database),
 NIPE_QA_RECOVERY_URL:url(TARGET.database)
});
const authorized=Object.freeze({
 ...environment,
 NIPE_QA_SCHEMA_CONFIRM:'APPLY-SCHEMA-ONLY-TO-NIPE-QA',
 NIPE_QA_SYNTHETIC_SOURCE_CONFIRM:'USE-REVIEWED-QA-SYNTHETIC-SCHEMA',
 NIPE_QA_TARGET_PROJECT:SOURCE.project,
 NIPE_QA_TARGET_BRANCH:SOURCE.branch,
 NIPE_QA_TARGET_PROTECTED_ATTESTATION:'PROTECTED-QA-BRANCH-VERIFIED'
});
const metadata=()=>({
 db:SOURCE.database,userTables:EXPECTED.userTables,
 columnFingerprint:EXPECTED.columnFingerprint,
 tenantRuntimeSchema:EXPECTED.tenantRuntimeSchema,
 compatibilitySchema:EXPECTED.compatibilitySchema,
 templateOwner:'edusentia_provisioner',
 templateConnectionsAllowed:false,
 extraQaObjectsPresent:2
});
const before=()=>({db:TARGET.database,userTables:0,columnFingerprint:null});
const after=()=>({db:TARGET.database,userTables:291,columnFingerprint:EXPECTED.columnFingerprint});
function readonly(result=metadata(),target=before()){
 return async spec=>JSON.stringify(spec.kind==='sourceMetadata'?result:target);
}
test('synthetic source and destination are pinned to isolated QA, never live production',()=>{
 const source=validateQaUrl(environment.NIPE_QA_SYNTHETIC_SOURCE_URL,SOURCE.database);
 const dest=validateQaUrl(environment.NIPE_QA_RECOVERY_URL,TARGET.database);
 const plan=buildSyntheticPlan(source,dest);
 assert.equal(source.database,'edusentia_qa_000001');
 assert.equal(dest.database,'edusentia_nipe_disaster_recovery_20261207');
 for(const p of Object.values(plan)){
   assert.ok(!p.args.some(a=>a.includes('edusentia_nis_000001')||a.includes('ep-green-night')));
   assert.ok(!p.args.some(a=>a.includes('synthetic-only-password')));
 }
 assert.ok(plan.dump.args.includes('--schema-only'));
 assert.ok(plan.dump.args.includes('--no-privileges'));
 assert.ok(plan.apply.args.includes('--single-transaction'));
 assert.ok(plan.apply.args.includes('--set=VERBOSITY=sqlstate'));

 assert.deepEqual(plan.apply.args.slice(plan.apply.args.indexOf('--file'),plan.apply.args.indexOf('--file')+2),['--file','-']);
 assert.throws(()=>validateQaUrl(url('edusentia_nis_000001'),SOURCE.database),SafeRecoveryError);
 assert.throws(()=>buildSyntheticPlan(dest,source),SafeRecoveryError);
});
test('catalogue SQL is read-only and never reads school rows',()=>{
 assert.match(SOURCE_METADATA_SQL,/pg_class/);
 assert.match(SOURCE_METADATA_SQL,/app.release_identity/);
 assert.match(TARGET_METADATA_SQL,/pg_attribute/);
 assert.doesNotMatch(SOURCE_METADATA_SQL+TARGET_METADATA_SQL,/FROM\s+public\.students|FROM\s+authn\.users|INSERT\s+INTO|UPDATE\s+public|DELETE\s+FROM/i);
 assert.equal(SYNTHE_QA.expectedTables,291);
});
test('only reviewed synthetic schema catalogue is accepted',()=>{
 assert.equal(assertSourceCatalog(metadata()),true);
 for(const [k,v] of [
 ['db','edusentia_nis_000001'],['userTables',290],
 ['columnFingerprint','0'.repeat(32)],['tenantRuntimeSchema','0019'],
 ['compatibilitySchema','0047'],['templateOwner','edusentia_owner'],
 ['templateConnectionsAllowed',true],['extraQaObjectsPresent',1]
 ]){
  const m=metadata();m[k]=v;
  assert.throws(()=>assertSourceCatalog(m),/QA_SYNTHETIC_SOURCE_NOT_CERTIFIED/);
 }
});
test('only empty, exact recovery target is valid before import',()=>{
 assert.equal(assertTargetCatalog(before()),true);
 assert.equal(assertTargetCatalog(after(),'after'),true);
 for(const bad of [{...before(),userTables:1},{...before(),db:'edusentia_nis_000001'}])
  assert.throws(()=>assertTargetCatalog(bad),SafeRecoveryError);
 assert.throws(()=>assertTargetCatalog({...after(),columnFingerprint:'0'.repeat(32)},'after'),SafeRecoveryError);
});
test('schema-only import requires five exact QA-only authorization values',()=>{
 assert.equal(assertSyntheticMode(['--preflight'],{}),false);
 assert.throws(()=>assertSyntheticMode(['--apply-qa-synthetic-schema-only'],{}),/QA_SYNTHETIC_WRITE_NOT_AUTHORIZED/);
 assert.equal(assertSyntheticMode(['--apply-qa-synthetic-schema-only'],authorized),true);
 for(const k of ['NIPE_QA_SCHEMA_CONFIRM','NIPE_QA_SYNTHETIC_SOURCE_CONFIRM',
  'NIPE_QA_TARGET_PROJECT','NIPE_QA_TARGET_BRANCH','NIPE_QA_TARGET_PROTECTED_ATTESTATION']){
  const e={...authorized,[k]:'wrong'};
  assert.throws(()=>assertSyntheticMode(['--apply-qa-synthetic-schema-only'],e),SafeRecoveryError);
 }
});
test('read-only preflight never opens pg_dump or destination schema write',async()=>{
 let attempts=0;
 const result=await bootstrapSynthetic({
  argv:['--preflight'],env:environment,scalar:readonly(),
  apply:async()=>{attempts++;throw Error('unexpected write');}
 });
 assert.equal(attempts,0);
 assert.equal(result.status,'QA_SYNTHETIC_SOURCE_PREFLIGHT_PASSED');
 assert.equal(result.schemaInstalled,false);
 assert.equal(result.productionTouched,false);
});
test('live source drift, quarantined template changes or populated target blocks preflight',async()=>{
 const cases=[
  [metadata(),{...before(),userTables:1}],
  [{...metadata(),columnFingerprint:'0'.repeat(32)},before()],
  [{...metadata(),templateConnectionsAllowed:true},before()]
 ];
 for(const [src,tgt] of cases){
  await assert.rejects(()=>bootstrapSynthetic({
   argv:['--preflight'],env:environment,scalar:readonly(src,tgt)
  }),SafeRecoveryError);
 }
});
test('QA-only synthetic schema import invokes only schema commands and rechecks target',async()=>{
 let applied=false,afterState=false;
 const scalar=async spec=>JSON.stringify(spec.kind==='sourceMetadata'?metadata():(afterState?after():before()));
 const result=await bootstrapSynthetic({
  argv:['--apply-qa-synthetic-schema-only'],env:authorized,scalar,
  apply:async (dump,psql)=>{
   assert.equal(dump.exe,'pg_dump');assert.equal(psql.exe,'psql');
   assert.equal(dump.kind,'schemaDump');assert.equal(psql.kind,'schemaApply');
   assert.equal(applied,false);applied=true;afterState=true;
  }
 });
 assert.equal(applied,true);
 assert.equal(result.status,'QA_SYNTHETIC_SCHEMA_ONLY_INITIALIZED');
 assert.equal(result.schoolDataImported,false);
 assert.equal(result.encryptedArchiveRestored,false);
});
test('atomic postflight checks the exact QA database and full table fingerprint',()=>{
 assert.match(POSTFLIGHT_SQL,/DO \$nipe_schema_verify\$/);
 assert.match(POSTFLIGHT_SQL,/current_database\(\)/);
 assert.match(POSTFLIGHT_SQL,/291/);
 assert.ok(POSTFLIGHT_SQL.includes(EXPECTED.columnFingerprint));
 assert.match(POSTFLIGHT_SQL,/END;\n\$nipe_schema_verify\$;/);
});
test('postflight normalizes dump-cleared search_path before search-path-sensitive format_type fingerprint',()=>{
  const fix="PERFORM pg_catalog.set_config('search_path','public',true);";
  const fixedAt=POSTFLIGHT_SQL.indexOf(fix);
  const hashAt=POSTFLIGHT_SQL.indexOf('INTO table_fingerprint');
  assert.ok(fixedAt>0 && hashAt>fixedAt,
    'schema hash must run after restoring the public search path inside the atomic postflight');
  assert.match(POSTFLIGHT_SQL,/ERRCODE='PZ101'/);
  assert.match(POSTFLIGHT_SQL,/ERRCODE='PZ102'/);
  // Read-only Neon checks on 2026-12-08 proved the same 291-table QA
  // catalogue hashes differently with public and empty search_path:
  const knownCatalogFingerprints={public:'a5eb6c07c78f238070b56aa919fbab5d',
    empty:'f705f29f7eaf46818f46a6fb1715cb0a'};
  assert.equal(knownCatalogFingerprints.public,EXPECTED.columnFingerprint);
  assert.notEqual(knownCatalogFingerprints.public,knownCatalogFingerprints.empty);
});
test('psql applies postflight in the same atomic transaction',async()=>{
 const c=buildSyntheticPlan(
  validateQaUrl(environment.NIPE_QA_SYNTHETIC_SOURCE_URL,SOURCE.database),
  validateQaUrl(environment.NIPE_QA_RECOVERY_URL,TARGET.database));
 const started=[];let input='';
 const spawnImpl=(exe,args)=>{
  started.push({exe,args});const child=new EventEmitter();
  child.stdout=new PassThrough();child.stderr=new PassThrough();
  child.stdin=new PassThrough();child.kill=()=>{};
  child.stdin.on('data',chunk=>input+=chunk.toString());
  child.stdin.on('finish',()=>queueMicrotask(()=>child.emit('close',0)));
  return child;
 };
 await applyVerifiedSchema(c.apply,Buffer.from('CREATE TABLE public.synthetic (id int);\n'),
  {spawnImpl,postflightSql:POSTFLIGHT_SQL});
 assert.equal(started.length,1);
 assert.ok(started[0].args.includes('--single-transaction'));
 assert.ok(started[0].args.includes('--file'));
 assert.match(input,/CREATE TABLE public.synthetic/);
 assert.ok(input.indexOf('CREATE TABLE public.synthetic')<input.indexOf('DO \$nipe_schema_verify\$'));
});

test('operator progress callback receives only fixed QA schema phase labels',async()=>{
 const phases=[];let applied=false,afterState=false;
 const scalar=async spec=>JSON.stringify(spec.kind==='sourceMetadata'?metadata():(afterState?after():before()));
 const result=await bootstrapSynthetic({
  argv:['--apply-qa-synthetic-schema-only'],env:authorized,scalar,
  progress:phase=>phases.push(phase),
  apply:async (dump,psql,{progress})=>{
    assert.equal(dump.kind,'schemaDump');
    assert.equal(psql.kind,'schemaApply');
    progress('SCHEMA_EXPORT_STARTED');
    progress('SCHEMA_EXPORT_VERIFIED_IMPORT_STARTED');
    progress('SCHEMA_IMPORT_TRANSACTION_COMPLETE');
    applied=true;afterState=true;
  }
 });
 assert.equal(applied,true);
 assert.equal(result.status,'QA_SYNTHETIC_SCHEMA_ONLY_INITIALIZED');
 assert.deepEqual(phases,[
  'SCHEMA_EXPORT_STARTED',
  'SCHEMA_EXPORT_VERIFIED_IMPORT_STARTED',
  'SCHEMA_IMPORT_TRANSACTION_COMPLETE',
  'SCHEMA_POSTFLIGHT_VERIFIED'
 ]);
 assert.ok(!phases.some(x=>x.includes('postgresql://')||x.includes('password')));
});
