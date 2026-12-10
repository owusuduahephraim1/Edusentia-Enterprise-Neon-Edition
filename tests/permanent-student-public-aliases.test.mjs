import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const sql=read("database/reference-compat/0102_permanent_student_public_aliases.sql");
const worker=read("worker/src/certified-rpc.ts");
const provisioning=read("worker/src/provisioning.ts");
const students=read("frontend/parity-students.js");
const installer=read("database/reference-compat/install-operational-parity.sh");
const sw=read("frontend/service-worker.js");
const html=read("frontend/index.html");

test("permanent public student aliases use protected non-recycled per-division sequences",()=>{
  assert.match(sql,/student_public_aliases/);
  assert.match(sql,/student_id uuid primary key/);
  assert.match(sql,/unique\(school_code,class_prefix,serial_no\)/);
  assert.match(sql,/student_public_alias_immutable before update or delete/i);
  assert.match(sql,/AFTER INSERT ON public.enrollments/i);
  assert.match(sql,/pg_advisory_xact_lock/i);
  assert.match(sql,/on conflict\(class_prefix\) do update/i);
  assert.match(sql,/last_number\+1/);
  assert.match(sql,/public\.student_class_identifier_prefix\(new\.class_id\)/i);
  assert.doesNotMatch(sql,/UPDATE\s+public\.students\s+SET\s+admission_no/i);
  assert.doesNotMatch(sql,/UPDATE\s+public\.school_settings\s+SET\s+tenant_code/i);
  assert.doesNotMatch(sql,/on delete cascade/i);
});
test("initial school identity is server-provisioned, verified and write-once",()=>{
  assert.match(sql,/app\.configure_student_public_school_code/i);
  assert.match(sql,/short_code !~ '\^\[A-Z\]\{3\}/);
  assert.match(sql,/v_canonical<>canonical_code/i);
  assert.match(sql,/v_previous is not null and v_previous<>short_code/i);
  assert.match(sql,/revoke all on public\.student_public_aliases from public,edusentia_worker_runtime/i);
  assert.match(sql,/revoke all on function app\.configure_student_public_school_code\(text,text\) from public/i);
  assert.match(provisioning,/tc\.public_school_code/);
  assert.match(provisioning,/configurePublicStudentCode/);
  assert.match(provisioning,/app\.configure_student_public_school_code/);
  assert.match(provisioning,/if\(!t\.public_school_code\)return/);
});
test("existing certified school access gates still restrict short-code reads",()=>{
  assert.match(sql,/public\.search_students_v5\(/);
  assert.match(sql,/public\.get_student_record_v5\(/);
  assert.match(sql,/where v_id is null or \(q\.rec->>'id'\)::uuid=v_id/i);
  assert.match(worker,/case "get_student_record_v5"/);
  assert.match(worker,/public\.search_students_public_v1/);
  assert.match(worker,/public\.get_student_record_public_v1/);
  assert.match(sql,/grant execute on function public\.search_students_public_v1/);
  assert.match(sql,/grant execute on function public\.get_student_record_public_v1/);
});
test("student UI shows short public alias while retaining canonical compatibility",()=>{
  assert.match(students,/row\.public_admission_no\|\|row\.admission_no/);
  assert.match(students,/System: /);
  assert.match(students,/\["admission_no","public_admission_no","full_name"/);
  assert.match(students,/r\.admission_no,r\.public_admission_no\|\|""/);
  assert.match(students,/student\.public_admission_no\|\|admission/);
  assert.match(students,/admission_no:student\.admission_no\|\|""/);
});
test("fresh tenant-template and cached application include alias edition without changing other modules",()=>{
  assert.match(installer,/run_once "0102_permanent_student_public_aliases"/);
  assert.match(sw,/edusentia-neon-v58-short-student-aliases-v1/);
  assert.match(sw,/parity-students\.js\?v=20261210-short-alias-v1/);
  assert.match(html,/parity-students\.js\?v=20261210-short-alias-v1/);
  assert.match(read("scripts/verify-enterprise-ui-release-assets.mjs"),/parity-students\.js\?v=20261210-short-alias-v1/);
});
test("school code remains immutable after initial provisioning",()=>{
  assert.match(sql,/create trigger student_public_school_code_immutable before update of public_school_code/i);
  assert.match(sql,/student_public_school_code_is_permanent/);
  assert.match(sql,/revoke all on function public.guard_student_public_school_code_update\(\) from public/i);
});
test("production Worker release verifies every isolated tenant migration before publication",()=>{
  const wf=read(".github/workflows/deploy-worker.yml");
  const gate=read("scripts/verify-student-public-alias-release-readiness.mjs");
  const migrate=wf.indexOf("Install production Neon schema and verify all tenants without rotating live credentials");
  const check=wf.indexOf("verify-student-public-alias-release-readiness.mjs");
  const publish=wf.indexOf("Final deploy and live health check");
  assert(migrate>0&&check>migrate&&publish>check);
  assert.match(gate,/validateProductionConnection/);
  assert.match(gate,/0102_permanent_student_public_aliases/);
  assert.match(gate,/student_public_school_code_immutable/);
  assert.match(gate,/student_public_alias_immutable/);
  assert.match(gate,/NIS-000001/);
  assert.match(gate,/public_school_code is null/);
  // Nipe with NULL public school code must never have an issued alias;
  // verify it through the private attestation, not a maintenance direct read.
  assert.match(read("database/reference-compat/0104_student_public_alias_release_integrity.sql"),
    /a\.school_code is distinct from expected_public_code/);
  assert.match(gate,/not has_table_privilege/);
  for(const required of [
    "0104_student_public_alias_release_integrity",
    "app.verify_student_public_alias_release_integrity",
    "not has_table_privilege('edusentia_worker_runtime'",
    "Unexpected school control-plane metadata",
    "const approvedShortCode="
  ])assert.ok(gate.includes(required),"missing release invariant: "+required);
  assert.doesNotMatch(gate,/from public\\.student_public_aliases a/,"Maintenance role must not inspect private alias rows directly");
});

test("portable encrypted backups preserve aliases, immutable high-watermarks and legacy restore safety",()=>{
  const backup=read("worker/src/backup-service.ts");
  const restore=read("worker/src/restore-service.ts");
  const migration=read("database/reference-compat/0103_student_public_alias_backup_restore.sql");
  for(const table of ["student_public_alias_sequences","student_public_aliases"]){
    assert(backup.includes('"'+table+'"'),"Backup inventory missing "+table);
    assert(restore.includes('"'+table+'"'),"Restore inventory missing "+table);
    assert(migration.includes("'"+table+"'"),"SQL allowlist missing "+table);
  }
  assert.match(migration,/greatest\(public\.student_public_alias_sequences\.last_number,excluded\.last_number\)/);
  assert.match(migration,/Immutable historical admission alias conflict/);
  assert.match(migration,/on conflict\(student_id\) do nothing/);
  assert.match(restore,/restore_public_admissions_missing/);
  assert.match(restore,/archivedPublicCode!==currentPublicCode/);
  assert.match(restore,/school_restore_apply_student_public_alias_table/);
  assert.match(installer,/run_once "0103_student_public_alias_backup_restore"/);
  assert.match(installer,/run_once "0104_student_public_alias_release_integrity"/);
  const gate=read("scripts/verify-student-public-alias-release-readiness.mjs");
  assert.match(gate,/0103_student_public_alias_backup_restore/);
  assert.match(gate,/school_restore_apply_student_public_alias_table/);
});

test("locked tenant template must certify public student IDs and backups before lock",()=>{
  const template=read("database/tenant-template/install.sh");
  const operationalInstall=template.indexOf('TARGET_DATABASE_URL="$TEMPLATE_URL" bash database/reference-compat/install-operational-parity.sh');
  const verify=template.indexOf("student_public_alias_contract_ok=");
  const lock=template.lastIndexOf("with allow_connections false;");
  assert(operationalInstall>=0&&verify>operationalInstall&&lock>verify,"template verification must follow installation and precede lock");
  for(const identifier of [
    "0102_permanent_student_public_aliases",
    "0103_student_public_alias_backup_restore",
    "0104_student_public_alias_release_integrity",
    "app.verify_student_public_alias_release_integrity",
    "student_public_alias_immutable",
    "allocate_student_public_alias_on_enrollment",
    "school_restore_apply_student_public_alias_table",
    "student_public_alias_sequences",
    "student_public_aliases",
    "backup_worker_read_batch",
    "backup_worker_read_table"
  ])assert(template.slice(verify,lock).includes(identifier),"missing template certification for "+identifier);
  assert(template.includes('test "$student_public_alias_contract_ok" = "t"'),"missing fail-closed template gate");
});
