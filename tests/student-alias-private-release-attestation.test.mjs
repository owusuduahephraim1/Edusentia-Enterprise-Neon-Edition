import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=source("database/reference-compat/0104_student_public_alias_release_integrity.sql");
const gate=source("scripts/verify-student-public-alias-release-readiness.mjs");
const installer=source("database/reference-compat/install-operational-parity.sh");
const template=source("database/tenant-template/install.sh");
const deploy=source(".github/workflows/deploy-worker.yml");
const workflow=source(".github/workflows/student-public-alias-release-integrity-qa.yml");

test("release integrity reveals only Boolean, never student identity rows to runtime or Worker",()=>{
  assert.match(sql,/returns boolean\s+language sql stable security definer/i);
  assert.match(sql,/set search_path=pg_catalog/i);
  assert.match(sql,/revoke all on function app\.verify_student_public_alias_release_integrity\(text,text\)\s+from public/i);
  assert.match(sql,/grant execute on function app\.verify_student_public_alias_release_integrity\(text,text\)\s+to edusentia_runtime/i);
  assert.doesNotMatch(sql,/grant (?:select|all) on public\.student_public_alias/i);
  assert.doesNotMatch(sql,/grant execute on function app\.verify_student_public_alias_release_integrity\(text,text\)\s+to edusentia_worker_runtime/i);
  assert.match(sql,/rolbypassrls/i,"Fail if forced RLS could hide private rows");
  assert.match(sql,/last_number<a\.serial_no/i,"Check actual serial high-watermark");
  assert.match(sql,/ss\.tenant_code is distinct from expected_tenant_code/i);
  assert.match(sql,/a\.school_code is distinct from expected_public_code/i);
  assert.match(sql,/a\.public_admission_no is distinct from/i);
  assert.match(sql,/e\.deleted_at is null/i,"Active enrollments must have public aliases");
  assert.match(sql,/public\.school_settings/i);
});

test("production release must attest every tenant against the master-approved school code",()=>{
  assert.match(gate,/select tenant_code\|\|'\|'\|\|database_name/);
  assert.ok(gate.includes('const approvedShortCode=canonical==="NIS-000001"||publicCode===""?"null":' ));
  assert.match(gate,/and public_school_code='NIS26'/);
  assert.match(gate,/settings->>'display_school_code'='NIS26'/);
  assert.match(gate,/tenant_code='NIS-000001' and public_school_code is null/);
  assert.match(gate,/app\.verify_student_public_alias_release_integrity\('\$\{canonical\}',\$\{approvedShortCode\}\)/);
  assert.match(gate,/0104_student_public_alias_release_integrity/);
  assert.match(gate,/not has_function_privilege\('edusentia_worker_runtime'/);
  assert.doesNotMatch(gate,/from public\.student_public_aliases a/,"Maintenance query should not read private tables directly");
  assert.match(gate,/Unexpected school control-plane metadata/);
  assert.match(gate,/Unexpected isolated school database or public identity/);
});

test("new tenancy and locked template both require the private release attestation",()=>{
  assert.match(installer,/run_once "0104_student_public_alias_release_integrity"/);
  assert.match(template,/0104_student_public_alias_release_integrity/);
  assert.match(template,/has_function_privilege\('edusentia_runtime'/);
  assert.match(template,/NOT has_function_privilege\('edusentia_worker_runtime'/);
  assert.match(template,/test "\$student_public_alias_contract_ok" = "t"/);
});

test("local-only SQL workflow tests production SQL without opening Neon or Cloudflare",()=>{
  assert.match(workflow,/services:\s+postgres:/);
  assert.match(workflow,/postgres:16/);
  assert.match(workflow,/psql -X -v ON_ERROR_STOP=1 -f tests\/fixtures\/student-alias-private-release-integrity-qa\.sql/);
  assert.doesNotMatch(workflow,/\bNEON_DATABASE_URL\b|CLOUDFLARE_API_TOKEN|wrangler deploy|--remote/i);
  const fixture=source("tests/fixtures/student-alias-private-release-integrity-qa.sql");
  assert.match(fixture,/\\i database\/reference-compat\/0104_student_public_alias_release_integrity\.sql/);
  assert.match(fixture,/rewound alias allocator was accepted/);
  assert.match(fixture,/mismatched issued school identity was accepted/);
  assert.match(fixture,/missing active enrolment alias was accepted/);
  assert.match(deploy,/student_alias_activation_gate/);
  assert.match(deploy,/exit 1[\s\S]*?deploy:/);
});

test("Nipe admissions are compared before and after all migrations without exposing rows",()=>{
  const start=deploy.indexOf('nipe_before="$(nipe_admissions_digest)"');
  const install=deploy.indexOf('bash database/install-master.sh',start);
  const tenants=deploy.indexOf('bash scripts/update-isolated-operational-tenants.sh',install);
  const end=deploy.indexOf('nipe_after="$(nipe_admissions_digest)"',tenants);
  const compare=deploy.indexOf('"$nipe_before" != "$nipe_after"',end);
  assert.ok(start>0 && install>start && tenants>install && end>tenants && compare>end);
  assert.match(deploy,/row_security=off -c default_transaction_read_only=on/);
  assert.match(deploy,/jsonb_build_array\(id,admission_no,deleted_at is null\) order by id/);
  assert.match(deploy,/having count\(\*\)>0 and current_database\(\)='edusentia_nis_000001'/);
  assert.doesNotMatch(deploy,/echo .*\$nipe_(before|after)/);
});
