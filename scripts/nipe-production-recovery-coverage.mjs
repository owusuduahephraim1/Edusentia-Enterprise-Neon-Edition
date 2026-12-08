// Read-only source-code recovery coverage audit for Nipe International School.
// Never opens a database, decrypts an archive, touches R2 or reads school records.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve,dirname} from "node:path";

const ROOT=resolve(dirname(fileURLToPath(import.meta.url)),"..");
export const NIS_FINANCE_TABLES=Object.freeze([
 "accounts_office_staff","fee_accounts","fee_allocations","fee_group_classes",
 "fee_groups","fee_items","fee_schedules","fee_transactions",
 "guardian_contact_events","hold_overrides","hold_policy","invoices",
 "payments","payroll_entries","payroll_item_lines","payroll_items",
 "payroll_profiles","payroll_rules","payroll_runs","salary_grades","teacher_loans"
]);
export const PROTECTED_BUCKETS=Object.freeze([
 "student-photos","staff-photos","school-branding","report-pdfs",
 "headteacher-signatures","principal-signatures","report-card-templates","certificate-pdfs","certificate-templates"
]);

export function extractLiteralArray(source,constant){
 if(typeof source!=="string"||!/^[_a-zA-Z][a-zA-Z0-9_]*$/.test(constant))
   throw Error("Invalid static inventory input");
 const pattern=new RegExp("const\\s+"+constant+"\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as\\s+const\\s*;?");
 const match=source.match(pattern);
 if(!match)throw Error("Required runtime inventory not found: "+constant);
 const literals=[...match[1].replace(/\/\/[^\n]*/g,"").matchAll(/"([^"]+)"/g)].map(x=>x[1]);
 if(literals.length===0||new Set(literals).size!==literals.length||
    literals.some(v=>!/^[a-z][a-z0-9_-]*$/.test(v)))
   throw Error("Invalid or duplicate runtime inventory: "+constant);
 return literals;
}
function distinctSorted(values){
 if(!Array.isArray(values)||values.some(x=>typeof x!=="string"||!/^[a-z][a-z0-9_.-]*$/.test(x)))
   throw Error("Malformed inventory list");
 if(new Set(values).size!==values.length)throw Error("Duplicate inventory name");
 return [...values].sort();
}
export function assessCoverage({backupTables,restoreTables,financeTables,buckets,
    restoreBuckets=buckets,independentRecoveryProof=[],realRestoreEvidence=null}){
 const exported=distinctSorted(backupTables),replayed=distinctSorted(restoreTables),
   finance=distinctSorted(financeTables),protectedStorage=distinctSorted(buckets),
   restoreStorage=distinctSorted(restoreBuckets),
   documented=distinctSorted(independentRecoveryProof);
 if(!finance.length)throw Error("Finance catalogue evidence is missing; fail closed");
 const source=new Set(exported),restore=new Set(replayed),proof=new Set(documented);
 const missingRestoreReplay=exported.filter(x=>!restore.has(x)&&!proof.has(x));
 const missingFinanceCoverage=finance.map(x=>"finance."+x).filter(x=>!source.has(x)&&!proof.has(x));
 const missingProtectedBuckets=PROTECTED_BUCKETS.filter(x=>!protectedStorage.includes(x));
 const missingRestoreBuckets=PROTECTED_BUCKETS.filter(x=>!restoreStorage.includes(x));
 const missingSourceForRestore=replayed.filter(x=>!source.has(x));
 const coverageComplete=missingRestoreReplay.length===0&&
   missingFinanceCoverage.length===0&&missingProtectedBuckets.length===0&&
   missingRestoreBuckets.length===0&&
   missingSourceForRestore.length===0;
 const physicalRestoreVerified=realRestoreEvidence?.status==="real_restore_e2e_passed"&&
   realRestoreEvidence?.source==="nipe_production"&&
   realRestoreEvidence?.verified===true&&realRestoreEvidence?.isolatedTarget===true&&
   realRestoreEvidence?.checks?.database===true&&
   realRestoreEvidence?.checks?.files===true&&
   realRestoreEvidence?.checks?.identity===true&&
   realRestoreEvidence?.checks?.finance===true&&
   realRestoreEvidence?.checks?.audit===true&&
   realRestoreEvidence?.checks?.application===true&&
   realRestoreEvidence?.checks?.noProductionWrites===true;
 return {
  assessment:"NIS_PRODUCTION_RECOVERY_COVERAGE",
  status:coverageComplete?"COVERAGE_ELIGIBLE_FOR_REAL_RESTORE_TEST":"NO_GO_INCOMPLETE_COVERAGE",
  // Never certify a real restore from static code or caller-provided metadata.
  // Server-signed proof of an actually completed isolated restore is mandatory.
  realRestorationCertified:false,
  certificationReason:physicalRestoreVerified&&coverageComplete
    ?"Independent server-signed restore job attestation remains mandatory"
    :"Physical recovery and independent full-system verification remain outstanding",
  backupDatasetCount:exported.length,
  replayDatasetCount:replayed.length,
  financeSchemaTablesSeen:finance.length,
  missingRestoreReplay,
  missingFinanceCoverage,
  missingSourceForRestore,
  missingProtectedBuckets,
  missingRestoreBuckets
 };
}
export function auditRuntimeSources({root=ROOT}={}){
 const backup=readFileSync(resolve(root,"worker/src/backup-service.ts"),"utf8");
 const restore=readFileSync(resolve(root,"worker/src/restore-service.ts"),"utf8");
 return assessCoverage({
  backupTables:extractLiteralArray(backup,"TABLES"),
  restoreTables:extractLiteralArray(restore,"RESTORABLE_TABLES"),
  financeTables:[...NIS_FINANCE_TABLES],
  buckets:extractLiteralArray(backup,"SOURCE_BUCKETS"),
  restoreBuckets:extractLiteralArray(restore,"BUCKETS")
 });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const result=auditRuntimeSources();
  process.stdout.write(JSON.stringify(result,null,2)+"\n");
  if(result.status!=="COVERAGE_ELIGIBLE_FOR_REAL_RESTORE_TEST")process.exitCode=2;
 }catch{
  process.stderr.write("NIS_PRODUCTION_RECOVERY_COVERAGE_AUDIT_FAILED\n");
  process.exitCode=1;
 }
}
