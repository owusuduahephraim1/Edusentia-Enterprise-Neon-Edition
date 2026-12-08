/**
 * Read-only Nipe school recovery critical-data policy audit.
 *
 * Uses an exact COUNT(*) census of 24 selected real Nipe production tables,
 * the independently retrieved catalog of 274 physical tables, and the
 * actual portable backup / restore inventories from source code.
 *
 * No database access, archive decryption or school records are involved here.
 * This is NOT a point-in-time production census, physical restoration or
 * certified security plan; result is unconditionally NO-GO until externally
 * attested full-system recovery can be demonstrated.
 */
import {readFileSync} from "node:fs";
import {dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {extractLiteralArray} from "./nipe-production-recovery-coverage.mjs";

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const NAME=/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
export const APPROVED_STRATEGIES=Object.freeze([
 "preserve_security_sensitive","invalidate_on_restore",
 "preserve_append_only","reconcile_with_r2",
 "schema_version_reconcile","preserve_tenant_state",
 "preserve_recovery_history","restore_when_nonempty"
]);

export function assessNipeDataContinuity({
 catalog,observations,backupTables,restoreTables
}={}){
 if(catalog?.productionDatabase!=="edusentia_nis_000001"||
    catalog?.neonProjectId!=="calm-grass-25059501"||
    catalog?.neonBranchId!=="br-billowing-sun-b5jctvmk"||
    observations?.database!=="edusentia_nis_000001"||
    observations?.project_id!=="calm-grass-25059501"||
    observations?.branch_id!=="br-billowing-sun-b5jctvmk"||
    !Array.isArray(observations.datasets)||!Array.isArray(backupTables)||
    !Array.isArray(restoreTables))
   throw Error("NIPE_PRODUCTION_CONTINUITY_PROVENANCE_INVALID");
 const physical=new Set();
 for(const [schema,tables] of Object.entries(catalog.schemaTables??{})){
  if(!/^[a-z][a-z0-9_]*$/.test(schema)||!Array.isArray(tables))
   throw Error("NIPE_PRODUCTION_CATALOG_SCHEMA_INVALID");
  for(const t of tables){
   const key=schema+"."+t;
   if(!NAME.test(key)||physical.has(key))
    throw Error("NIPE_PRODUCTION_CATALOG_DUPLICATE");
   physical.add(key);
  }
 }
 if(physical.size!==274)throw Error("NIPE_PRODUCTION_CATALOG_REQUIRES_REVALIDATION");
 const back=new Set(backupTables.map(n=>n.includes(".")?n:"public."+n));
 const rest=new Set(restoreTables.map(n=>n.includes(".")?n:"public."+n));
 const covered=[],activeGaps=[],invalidations=[],unknown=[];
 const observed=new Set();
 for(const row of observations.datasets){
  if(!row||typeof row.table!=="string"||!NAME.test(row.table)||
     !physical.has(row.table)||observed.has(row.table)||
     !Number.isSafeInteger(row.observed_rows)||row.observed_rows<0||
     !APPROVED_STRATEGIES.includes(row.strategy)||
     typeof row.requirement!=="string"||row.requirement.length<10)
    throw Error("NIPE_PRODUCTION_CONTINUITY_CENSUS_INVALID");
  observed.add(row.table);
  const directRestore=back.has(row.table)&&rest.has(row.table);
  const item={
    table:row.table,observedRows:row.observed_rows,
    strategy:row.strategy,directPortableRecoveryAvailable:directRestore
  };
  if(row.strategy==="invalidate_on_restore"){
   // A real isolated executor must prove invalidation. Do NOT export sessions
   // as if they could preserve access to the original production account.
   invalidations.push(item);
  }else if(!directRestore){
   covered.push(item);
   if(row.observed_rows>0)activeGaps.push(item);
  }
 }
 for(const name of physical)if(!observed.has(name))unknown.push(name);
 // A correct static code/metadata inventory cannot sign a recovery test,
 // even if all critical tables are later included in a portable ZIP.
 return {
  status:"NO_GO_REAL_RESTORE_CONTINUITY_NOT_PROVEN",
  censusDate:observations.observation_date,
  censusConsistency:"nontransactional_per_table_counts",
  productionCatalogTables:physical.size,
  observedCriticalTables:observed.size,
  unclassifiedPhysicalTables:unknown.length,
  activeUncoveredTables:activeGaps.sort((a,b)=>a.table.localeCompare(b.table)),
  requiresAlternativeRecoveryEvidence:covered.sort((a,b)=>a.table.localeCompare(b.table)),
  requiresExplicitSessionChallengeInvalidation:invalidations.sort((a,b)=>a.table.localeCompare(b.table)),
  unclassifiedBySchema:Object.fromEntries(
   [...new Set(unknown.map(t=>t.split(".")[0]))].sort().map(schema=>[
    schema,unknown.filter(t=>t.startsWith(schema+".")).length
   ])
  ),
  productionBackupRestored:false,
  productionCredentialsRecovered:false,
  recoveryOnlyR2Restored:false,
  realRestorationCertified:false
 };
}
export function auditNipeDataContinuity({root=ROOT}={}){
 const catalog=JSON.parse(readFileSync(resolve(root,
   "config/nipe-production-recovery-schema-inventory-20261208.json"),"utf8"));
 const observations=JSON.parse(readFileSync(resolve(root,
   "config/nipe-production-data-continuity-check-20261208.json"),"utf8"));
 const backup=readFileSync(resolve(root,"worker/src/backup-service.ts"),"utf8");
 const restore=readFileSync(resolve(root,"worker/src/restore-service.ts"),"utf8");
 return assessNipeDataContinuity({
  catalog,observations,
  backupTables:extractLiteralArray(backup,"TABLES"),
  restoreTables:extractLiteralArray(restore,"RESTORABLE_TABLES")
 });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const report=auditNipeDataContinuity();
  process.stdout.write(JSON.stringify(report,null,2)+"\n");
  process.exitCode=2; // no unsupported production-recovery pass state
 }catch{
  process.stderr.write("NIS_PRODUCTION_DATA_CONTINUITY_AUDIT_FAILED\n");
  process.exitCode=1;
 }
}
