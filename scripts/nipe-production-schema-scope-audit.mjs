// Read-only source code + production catalog snapshot scope comparison.
// Never connects to Neon, opens an encrypted ZIP, or reads student records.
// A snapshot is not evidence of a live/complete recovery; recheck against the
// provider's fresh production catalog on every real-restore execution.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve,dirname} from "node:path";
import {extractLiteralArray} from "./nipe-production-recovery-coverage.mjs";

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const SNAPSHOT="config/nipe-production-recovery-schema-inventory-20261208.json";
const CRITICAL_SCHEMAS=new Set([
 "academics","app","audit","authn","documents","finance","public","services","storage"
]);
const normalizeIdentifier=v=>typeof v==="string"&&/^[a-z][a-z0-9_]*$/.test(v);
export function auditSchemaScope({catalog,backupTables,restoreTables,excludedWithIndependentProof=[]}){
 if(!catalog||typeof catalog!=="object"||!catalog.schemaTables||
    catalog.productionDatabase!=="edusentia_nis_000001"||
    catalog.neonProjectId!=="calm-grass-25059501"||
    catalog.neonBranchId!=="br-billowing-sun-b5jctvmk")
   throw Error("Production catalog provenance missing or wrong environment");
 if(!Array.isArray(backupTables)||!Array.isArray(restoreTables)||!Array.isArray(excludedWithIndependentProof))
   throw Error("Missing inventory inputs");
 const source=new Set(),backup=new Set(),restored=new Set(),exclusions=new Set();
 for(const [schema,tables] of Object.entries(catalog.schemaTables)){
  if(!CRITICAL_SCHEMAS.has(schema)||!Array.isArray(tables)||tables.length===0||tables.some(x=>!normalizeIdentifier(x)))
   throw Error("Malformed or unreviewed production schema: "+schema);
  for(const t of tables){const id=schema+"."+t;if(source.has(id))throw Error("Repeated production catalog table");source.add(id);}
 }
 for(const name of backupTables){const id=name.includes(".")?name:"public."+name;
  if(!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(id)||backup.has(id))throw Error("Invalid duplicate backup dataset");
  backup.add(id);
 }
 for(const name of restoreTables){const id=name.includes(".")?name:"public."+name;
  if(!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(id)||restored.has(id))throw Error("Invalid duplicate restore dataset");
  restored.add(id);
 }
 for(const id of excludedWithIndependentProof){
  if(!/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/.test(id)||exclusions.has(id)||!source.has(id))
   throw Error("Unsupported or repeated independently recovered dataset");
  exclusions.add(id);
 }
 const unclassified=[...source].filter(id=>!(backup.has(id)&&restored.has(id))&&!exclusions.has(id)).sort();
 const nonexistentBackup=[...backup].filter(id=>!source.has(id)).sort();
 const missingReplay=[...backup].filter(id=>!restored.has(id)).sort();
 const bySchema={};for(const id of unclassified){const schema=id.split(".")[0];(bySchema[schema]??=[]).push(id);}
 // Independent proof cannot be accepted by a static audit as a certificate:
 // a signed record from a real isolated restore is still required.
 return {
  status:unclassified.length===0&&nonexistentBackup.length===0&&missingReplay.length===0
   ?"CATALOG_COVERAGE_REQUIRES_FRESH_PROVIDER_VALIDATION":"NO_GO_UNCLASSIFIED_PRODUCTION_TABLES",
  evidenceType:"static_catalog_scope_review",
  snapshotDate:catalog.snapshotDate,
  catalogTables:source.size,
  backupDatasets:backup.size,
  restorableDatasets:restored.size,
  unclassifiedCount:unclassified.length,
  unclassifiedBySchema:bySchema,
  nonexistentBackupDatasets:nonexistentBackup,
  missingReplayDatasets:missingReplay,
  certified:false,
  realRestoreCompleted:false
 };
}
export function auditNipeProductionCatalog({root=ROOT}={}){
 const catalog=JSON.parse(readFileSync(resolve(root,SNAPSHOT),"utf8"));
 const backup=readFileSync(resolve(root,"worker/src/backup-service.ts"),"utf8");
 const restore=readFileSync(resolve(root,"worker/src/restore-service.ts"),"utf8");
 return auditSchemaScope({
  catalog,
  backupTables:extractLiteralArray(backup,"TABLES"),
  restoreTables:extractLiteralArray(restore,"RESTORABLE_TABLES")
 });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const output=auditNipeProductionCatalog();
  process.stdout.write(JSON.stringify(output,null,2)+"\n");
  if(output.status!=="CATALOG_COVERAGE_REQUIRES_FRESH_PROVIDER_VALIDATION")process.exitCode=2;
 }catch{
  process.stderr.write("NIPE_PRODUCTION_CATALOG_COVERAGE_AUDIT_FAILED\n");process.exitCode=1;
 }
}
