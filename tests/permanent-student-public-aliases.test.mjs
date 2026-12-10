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