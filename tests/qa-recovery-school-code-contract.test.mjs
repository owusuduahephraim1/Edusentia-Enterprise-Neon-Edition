import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const get=path=>fs.readFileSync(path,"utf8");
const schoolCode="SCH-000000";
test("synthetic archive school code matches real PostgreSQL school-settings format",()=>{
  assert.match(schoolCode,/^[A-Z]{3}-[0-9]{6}$/);
  assert.doesNotMatch("QA_000001",/^[A-Z]{3}-[0-9]{6}$/);
  const python=get("scripts/qa_recovery_archive.py");
  const importer=get("scripts/qa_recovery_neon_import.py");
  const fixture=get("tests/test_qa_recovery_archive.py");
  const jsFixture=get("tests/backup-zip-format-qa.test.mjs");
  const candidate=get("scripts/qa_recovery_candidate_r2.mjs");
  assert.match(python,/expected_school_code="SCH-000000"/);
  assert.match(python,/parser\.add_argument\("--synthetic-school-code", default="SCH-000000"\)/);
  assert.match(python,/expected_school_code == "SCH-000000"/);
  assert.match(python,/school_name.*startswith\("QA "\)/);
  assert.match(importer,/QA_SCHOOL_CODE = "SCH-000000"/);
  assert.match(importer,/QA_PLATFORM_TENANT_CODE = "QA_EDUSENTIA_BILLING"/);
  assert.match(fixture,/TENANT = "SCH-000000"/);
  assert.match(jsFixture,/tenant_code:"SCH-000000"/);
  assert.match(candidate,/evidence\.synthetic_school_code,"SCH-000000"/);
  assert.doesNotMatch(importer,/QA_SCHOOL_CODE = "QA_000001"/);
});
