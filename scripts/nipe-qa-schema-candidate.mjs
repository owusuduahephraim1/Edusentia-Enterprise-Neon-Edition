/**
 * Nipe isolated recovery: read-only QA schema-source candidate assessment.
 *
 * This module accepts CATALOGUE METADATA ONLY, never database URLs,
 * credentials, student records, encrypted archives, or Cloudflare objects.
 * Its output is NOT authorization to switch source databases or apply schema.
 */
export const SOURCE = Object.freeze({
  project:'damp-bird-25634962',
  branch:'br-withered-mode-bezu6i5q',
  host:'ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech',
  database:'edusentia_qa_000001'
});
export const TARGET = Object.freeze({
  project:SOURCE.project,
  branch:SOURCE.branch,
  host:SOURCE.host,
  database:'edusentia_nipe_disaster_recovery_20261207'
});
export const EXPECTED = Object.freeze({
  userTables:291,
  columnFingerprint:'a5eb6c07c78f238070b56aa919fbab5d',
  tenantRuntimeSchema:'0020',
  compatibilitySchema:'0048',
  backupTableDefinitions:64,
  productionTablesMatched:289,
  productionColumnsDiffering:0,
  extraQaTables:Object.freeze([
    'public.backup_recovery_reconciliation_events',
    'public.backup_verification_jobs'
  ])
});

export class SourceCandidateError extends Error{
  constructor(code){super(code);this.code=code;this.name='SourceCandidateError';}
}
const refuse=code=>{throw new SourceCandidateError(code);};
function exactIdentity(candidate,reference){
  return candidate&&typeof candidate==='object'&&
   ['project','branch','host','database'].every(k=>candidate[k]===reference[k]);
}
export function assessSchemaCandidate(evidence){
  // Missing evidence fails closed, even if a previous inspection succeeded.
  if(!evidence||typeof evidence!=='object'||Array.isArray(evidence))
    refuse('QA_SOURCE_EVIDENCE_REQUIRED');
  if(!exactIdentity(evidence.source,SOURCE)||!exactIdentity(evidence.target,TARGET))
    refuse('QA_SOURCE_IDENTITY_MISMATCH');
  if(evidence.template?.database!=='edusentia_tenant_template'||
     evidence.template.owner!=='edusentia_provisioner'||
     evidence.template.connectionsAllowed!==false)
    refuse('QA_TEMPLATE_QUARANTINE_CHANGED');
  if(evidence.targetProtected!==true||evidence.targetTableCount!==0)
    refuse('QA_RECOVERY_TARGET_NOT_EMPTY_OR_UNPROTECTED');
  if(evidence.userTables!==EXPECTED.userTables||
     evidence.columnFingerprint!==EXPECTED.columnFingerprint||
     evidence.tenantRuntimeSchema!==EXPECTED.tenantRuntimeSchema||
     evidence.compatibilitySchema!==EXPECTED.compatibilitySchema)
    refuse('QA_SOURCE_SCHEMA_DRIFT');
  if(evidence.backupTableDefinitions!==EXPECTED.backupTableDefinitions||
     evidence.productionTablesMatched!==EXPECTED.productionTablesMatched||
     evidence.productionColumnsDiffering!==EXPECTED.productionColumnsDiffering)
    refuse('QA_SOURCE_BACKUP_SCHEMA_INCOMPLETE');
  if(!Array.isArray(evidence.extraQaTables)||
     evidence.extraQaTables.length!==EXPECTED.extraQaTables.length||
     [...evidence.extraQaTables].sort().join('|')!==
       [...EXPECTED.extraQaTables].sort().join('|'))
    refuse('QA_SOURCE_UNREVIEWED_EXTRA_OBJECTS');
  return Object.freeze({
    status:'QA_SYNTHETIC_SCHEMA_CANDIDATE_REVIEWED',
    sourceDatabase:SOURCE.database,
    targetDatabase:TARGET.database,
    expectedTables:EXPECTED.userTables,
    backupDefinitionsChecked:EXPECTED.backupTableDefinitions,
    productionTouched:false,
    schoolDataImported:false,
    realArchiveDecrypted:false,
    schemaInstalled:false,
    authorizedToSwitchBootstrapSource:false,
    authorizedToRunRestore:false
  });
}
