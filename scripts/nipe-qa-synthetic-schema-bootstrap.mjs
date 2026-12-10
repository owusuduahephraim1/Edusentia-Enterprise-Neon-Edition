/**
 * Nipe confidential recovery: QA synthetic SCHEMA-ONLY source.
 * No real school data, source R2 objects, passwords or encryption keys are read.
 * The locked edusentia_tenant_template database is NEVER connected to or changed.
 * Both source and destination are hard-bound to the protected QA recovery branch.
 *
 * This script MUST run only in a trusted, private operator runtime with scoped
 * QA-only PostgreSQL credentials. It is not a GitHub Actions deployment script.
 */
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {QA,validateQaUrl,pgArgs,childEnvironment,runScalar,
  collectVerifiedSchema,applyVerifiedSchema,SafeRecoveryError} from './nipe-recovery-schema-bootstrap.mjs';
import {SOURCE,TARGET,EXPECTED,assessSchemaCandidate} from './nipe-qa-schema-candidate.mjs';

export const SYNTHE_QA=Object.freeze({
  source:SOURCE.database,
  target:TARGET.database,
  expectedTables:EXPECTED.userTables,
  expectedFingerprint:EXPECTED.columnFingerprint
});
const tableQuery = [
 "SELECT COUNT(*)::integer FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
 "WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema')",
 "AND n.nspname NOT LIKE 'pg_%'"
].join(' ');
const fingerprintQuery = [
 "SELECT md5(string_agg(n.nspname||'.'||c.relname||':'||a.attname||':'||",
 "format_type(a.atttypid,a.atttypmod)||':'||a.attnotnull::text,",
 "'|' ORDER BY n.nspname,c.relname,a.attnum))",
 "FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace",
 "JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped",
 "WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema')",
 "AND n.nspname NOT LIKE 'pg_%'"
].join(' ');

export const SOURCE_METADATA_SQL=[
 "SELECT json_build_object(",
 "'db',current_database(),",
 "'userTables',("+tableQuery+"),",
 "'columnFingerprint',("+fingerprintQuery+"),",
 "'tenantRuntimeSchema',(SELECT schema_version FROM app.release_identity",
 " WHERE edition='Edusentia Enterprise Neon Tenant Runtime' LIMIT 1),",
 "'compatibilitySchema',(SELECT schema_version FROM app.release_identity",
 " WHERE edition='Edusentia Enterprise Neon Edition' LIMIT 1),",
 "'templateOwner',(SELECT pg_get_userbyid(datdba) FROM pg_database",
 " WHERE datname='edusentia_tenant_template'),",
 "'templateConnectionsAllowed',(SELECT datallowconn FROM pg_database",
 " WHERE datname='edusentia_tenant_template'),",
 "'extraQaObjectsPresent',(SELECT COUNT(*)::integer FROM pg_class c",
 " JOIN pg_namespace n ON n.oid=c.relnamespace",
 " WHERE n.nspname='public' AND c.relkind IN ('r','p')",
 " AND c.relname IN ('backup_recovery_reconciliation_events','backup_verification_jobs'))",
 ")::text"
].join(' ');
export const TARGET_METADATA_SQL=[
 "SELECT json_build_object('db',current_database(),",
 "'userTables',("+tableQuery+"),'columnFingerprint',("+fingerprintQuery+"))::text"
].join(' ');

// psql --single-transaction executes the following assertion in the very
// same transaction as the schema import. On any mismatch, the entire import
// rolls back, rather than leaving an invalid partial recovery schema.
export const POSTFLIGHT_SQL=[
 "",
 "DO $nipe_schema_verify$",
 "DECLARE table_count integer; table_fingerprint text;",
 "BEGIN",
 "IF current_database()<>'edusentia_nipe_disaster_recovery_20261207' THEN",
 "RAISE EXCEPTION 'Incorrect isolated QA recovery destination' USING ERRCODE='PZ101'; END IF;",
 // pg_dump sets search_path to the empty string. format_type() renders
 // public-domain types differently under an empty path and under public.
 // The pinned baseline was computed with public in the search path.
 // Make this transaction-local setting explicit before checking the hash.
 "PERFORM pg_catalog.set_config('search_path','public',true);",
 "SELECT ("+tableQuery+") INTO table_count;",
 "SELECT ("+fingerprintQuery+") INTO table_fingerprint;",
 "IF table_count<>291 OR table_fingerprint<>'a5eb6c07c78f238070b56aa919fbab5d' THEN",
 "RAISE EXCEPTION 'QA recovery schema inventory mismatch' USING ERRCODE='PZ102'; END IF;",
 "END;",
 "$nipe_schema_verify$;",
 ""
].join('\n');

function refuse(code){throw new SafeRecoveryError(code);}
function spec(exe,args,conn,kind){
  return {exe,args,env:childEnvironment(conn),kind};
}
export function buildSyntheticPlan(source,target){
  if(source.database!==SOURCE.database || target.database!==TARGET.database ||
    source.host!==QA.host || target.host!==QA.host ||
    source.database===target.database)
    refuse('QA_SYNTHETIC_SCOPE_REFUSED');
  const psqlOpts=['--no-psqlrc','--no-align','--tuples-only','--quiet','--set=ON_ERROR_STOP=1'];
  return {
    sourceMetadata:spec('psql',[...psqlOpts,...pgArgs(source),'--command',SOURCE_METADATA_SQL],source,'sourceMetadata'),
    targetMetadata:spec('psql',[...psqlOpts,...pgArgs(target),'--command',TARGET_METADATA_SQL],target,'targetMetadata'),
    dump:spec('pg_dump',[...pgArgs(source),'--schema-only','--no-owner','--no-privileges','--no-comments','--no-security-labels'],source,'schemaDump'),
    apply:spec('psql',[...pgArgs(target),'--no-psqlrc','--set=ON_ERROR_STOP=1','--set=VERBOSITY=sqlstate','--single-transaction','--file','-','--quiet'],target,'schemaApply')
  };
}
function json(raw,kind){
  if(typeof raw!=='string'||raw.length>10000)refuse('QA_CATALOG_READ_FAILED');
  try{const parsed=JSON.parse(raw);if(!parsed||typeof parsed!=='object')throw Error();return parsed;}
  catch{refuse('QA_CATALOG_READ_FAILED');}
}
export function assertSourceCatalog(record){
  if(record?.db!==SOURCE.database || record.userTables!==EXPECTED.userTables ||
    record.columnFingerprint!==EXPECTED.columnFingerprint ||
    record.tenantRuntimeSchema!==EXPECTED.tenantRuntimeSchema ||
    record.compatibilitySchema!==EXPECTED.compatibilitySchema ||
    record.templateOwner!=='edusentia_provisioner' ||
    record.templateConnectionsAllowed!==false ||
    record.extraQaObjectsPresent!==2)
    refuse('QA_SYNTHETIC_SOURCE_NOT_CERTIFIED');
  return true;
}
export function assertTargetCatalog(record,phase='before'){
  if(record?.db!==TARGET.database)refuse('QA_DESTINATION_IDENTITY_REFUSED');
  if(phase==='before'){
    if(record.userTables!==0)refuse('QA_DESTINATION_NOT_EMPTY');
  }else if(record.userTables!==EXPECTED.userTables ||
    record.columnFingerprint!==EXPECTED.columnFingerprint){
    refuse('QA_DESTINATION_SCHEMA_MISMATCH');
  }
  return true;
}
export function assertSyntheticMode(argv,env){
  if(argv.length!==1 || !['--preflight','--apply-qa-synthetic-schema-only'].includes(argv[0]))
    refuse('QA_SYNTHETIC_MODE_REFUSED');
  const apply=argv[0]==='--apply-qa-synthetic-schema-only';
  if(apply && (
     env.NIPE_QA_SCHEMA_CONFIRM!=='APPLY-SCHEMA-ONLY-TO-NIPE-QA'||
     env.NIPE_QA_SYNTHETIC_SOURCE_CONFIRM!=='USE-REVIEWED-QA-SYNTHETIC-SCHEMA'||
     env.NIPE_QA_TARGET_PROJECT!==SOURCE.project||
     env.NIPE_QA_TARGET_BRANCH!==SOURCE.branch||
     env.NIPE_QA_TARGET_PROTECTED_ATTESTATION!=='PROTECTED-QA-BRANCH-VERIFIED'))
    refuse('QA_SYNTHETIC_WRITE_NOT_AUTHORIZED');
  return apply;
}
async function safeApply(dump,apply,{progress=()=>{}}={}){
  progress('SCHEMA_EXPORT_STARTED');
  const schema=await collectVerifiedSchema(dump);
  progress('SCHEMA_EXPORT_VERIFIED_IMPORT_STARTED');
  await applyVerifiedSchema(apply,schema,{postflightSql:POSTFLIGHT_SQL});
  progress('SCHEMA_IMPORT_TRANSACTION_COMPLETE');
}
export async function bootstrapSynthetic({
  argv=process.argv.slice(2),env=process.env,scalar=runScalar,apply=safeApply,progress=()=>{}
}={}){
  const mayApply=assertSyntheticMode(argv,env);
  const src=validateQaUrl(env.NIPE_QA_SYNTHETIC_SOURCE_URL,SOURCE.database);
  const dst=validateQaUrl(env.NIPE_QA_RECOVERY_URL,TARGET.database);
  const plan=buildSyntheticPlan(src,dst);
  const sourceRecord=json(await scalar(plan.sourceMetadata),'source');
  const beforeRecord=json(await scalar(plan.targetMetadata),'target');
  assertSourceCatalog(sourceRecord);
  assertTargetCatalog(beforeRecord,'before');
  // This candidate check pins the previous independent source/production
  // catalogue comparison. It is not a fresh production inspection and never
  // opens a production connection. The branch-protection bit is a required
  // separate live administrative attestation at execution time.
  const evidence={
    source:SOURCE,target:TARGET,
    template:{database:'edusentia_tenant_template',owner:sourceRecord.templateOwner,
      connectionsAllowed:sourceRecord.templateConnectionsAllowed},
    targetProtected:env.NIPE_QA_TARGET_PROTECTED_ATTESTATION==='PROTECTED-QA-BRANCH-VERIFIED',
    targetTableCount:beforeRecord.userTables,
    userTables:sourceRecord.userTables,
    columnFingerprint:sourceRecord.columnFingerprint,
    tenantRuntimeSchema:sourceRecord.tenantRuntimeSchema,
    compatibilitySchema:sourceRecord.compatibilitySchema,
    backupTableDefinitions:EXPECTED.backupTableDefinitions,
    productionTablesMatched:EXPECTED.productionTablesMatched,
    productionColumnsDiffering:EXPECTED.productionColumnsDiffering,
    extraQaTables:EXPECTED.extraQaTables
  };
  // For read-only preflight, the lack of administrator attestation means
  // only metadata can be checked, not a verified protected-branch certificate.
  if(mayApply)assessSchemaCandidate(evidence);
  if(!mayApply)return {status:'QA_SYNTHETIC_SOURCE_PREFLIGHT_PASSED',
    sourceTables:sourceRecord.userTables,targetTables:0,
    schemaInstalled:false,schoolDataImported:false,productionTouched:false};
  await apply(plan.dump,plan.apply,{progress});
  const after=json(await scalar(plan.targetMetadata),'target');
  assertTargetCatalog(after,'after');
  progress('SCHEMA_POSTFLIGHT_VERIFIED');
  return {status:'QA_SYNTHETIC_SCHEMA_ONLY_INITIALIZED',
    sourceTables:sourceRecord.userTables,targetTables:after.userTables,
    schemaInstalled:true,schoolDataImported:false,productionTouched:false,
    encryptedArchiveRestored:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  bootstrapSynthetic({progress:phase=>process.stderr.write('NIPE_QA_PHASE: '+phase+'\n')}).then(result=>process.stdout.write(JSON.stringify(result)+'\n'))
    .catch(error=>{
      process.stderr.write('NIPE_QA_SYNTHETIC_BOOTSTRAP_REFUSED: '+String(error?.code||'UNKNOWN')+'\n');
      process.exitCode=1;
    });
}
