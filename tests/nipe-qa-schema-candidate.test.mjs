import test from 'node:test';
import assert from 'node:assert/strict';
import {SOURCE,TARGET,EXPECTED,assessSchemaCandidate,SourceCandidateError} from '../scripts/nipe-qa-schema-candidate.mjs';

function evidence(){return {
  source:{...SOURCE},target:{...TARGET},
  template:{database:'edusentia_tenant_template',owner:'edusentia_provisioner',connectionsAllowed:false},
  targetProtected:true,targetTableCount:0,
  userTables:EXPECTED.userTables,columnFingerprint:EXPECTED.columnFingerprint,
  tenantRuntimeSchema:EXPECTED.tenantRuntimeSchema,
  compatibilitySchema:EXPECTED.compatibilitySchema,
  backupTableDefinitions:EXPECTED.backupTableDefinitions,
  productionTablesMatched:EXPECTED.productionTablesMatched,
  productionColumnsDiffering:EXPECTED.productionColumnsDiffering,
  extraQaTables:[...EXPECTED.extraQaTables]
};}
function rejects(v,code){assert.throws(()=>assessSchemaCandidate(v),e=>e instanceof SourceCandidateError&&e.code===code);}
test('catalogue-only candidate reports no approval and no restoration',()=>{
 const result=assessSchemaCandidate(evidence());
 assert.equal(result.status,'QA_SYNTHETIC_SCHEMA_CANDIDATE_REVIEWED');
 for(const flag of ['productionTouched','schoolDataImported','realArchiveDecrypted','schemaInstalled','authorizedToSwitchBootstrapSource','authorizedToRunRestore'])
   assert.equal(result[flag],false);
});
test('missing or malformed evidence is refused',()=>{
 rejects(undefined,'QA_SOURCE_EVIDENCE_REQUIRED');
 rejects([],'QA_SOURCE_EVIDENCE_REQUIRED');
});
test('production host, database, branch or project never become source',()=>{
 for(const [key,value] of [['host','ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech'],['database','edusentia_nis_000001'],['branch','br-billowing-sun-b5jctvmk'],['project','calm-grass-25059501']]){
   const e=evidence();e.source[key]=value;rejects(e,'QA_SOURCE_IDENTITY_MISMATCH');
 }
});
test('unreviewed target and unlocking the quarantined QA template fail closed',()=>{
 for(const modify of [e=>e.targetProtected=false,e=>e.targetTableCount=1,e=>e.template.connectionsAllowed=true,e=>e.template.owner='edusentia_owner']){
   const e=evidence();modify(e);assert.throws(()=>assessSchemaCandidate(e),SourceCandidateError);
 }
});
test('source schema version or fingerprint drift is refused',()=>{
 for(const [key,value] of [['userTables',290],['columnFingerprint','0'.repeat(32)],['tenantRuntimeSchema','0019'],['compatibilitySchema','0047']]){
   const e=evidence();e[key]=value;rejects(e,'QA_SOURCE_SCHEMA_DRIFT');
 }
});
test('missing backup definitions, mismatched columns or unexpected QA tables fail closed',()=>{
 for(const [key,value] of [['backupTableDefinitions',63],['productionTablesMatched',288],['productionColumnsDiffering',1]]){
   const e=evidence();e[key]=value;rejects(e,'QA_SOURCE_BACKUP_SCHEMA_INCOMPLETE');
 }
 const e=evidence();e.extraQaTables.push('public.new_unreviewed_table');
 rejects(e,'QA_SOURCE_UNREVIEWED_EXTRA_OBJECTS');
});
