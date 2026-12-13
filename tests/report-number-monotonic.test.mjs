import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const migration=read("database/reference-compat/0106_report_number_monotonic_sequence.sql");
const installer=read("database/reference-compat/install-operational-parity.sh");
const sourceSave=read("database/reference-compat/0085_report_attendance_and_comment_approval.sql");
const sourceBulk=read("database/reference-compat/0046_certified_reference_rpc_bulk.sql");
const sbaSource=read("database/reference-compat/0100_sba_scores_entry_foundation.sql");
const ui=read("frontend/sba-scores.js");
test("uses one atomic sequence instead of COUNT+1 for certified report numbers",()=>{
  assert.ok(migration.includes("CREATE SEQUENCE IF NOT EXISTS public.student_report_number_serial_seq"));
  assert.ok(migration.includes("nextval('public.student_report_number_serial_seq'::regclass)"));
  assert.ok(migration.includes("MAXVALUE 999999"));
  assert.ok(migration.includes("NO CYCLE"));
  assert.ok(migration.includes("LOCK TABLE public.student_reports IN SHARE ROW EXCLUSIVE MODE"));
  assert.ok(migration.includes("setval('public.student_report_number_serial_seq'::regclass,next_number,false)"));
  assert.doesNotMatch(migration,/count\(\*\)\s*\+\s*1\s+into\s+seq/i);
});
test("initializes from maximum historical suffix, including soft-deleted records",()=>{
  assert.ok(migration.includes("substring(r.report_number::text FROM '-([0-9]{6,})$')"));
  assert.ok(migration.includes("highest_issued+1"));
  assert.ok(migration.includes("sequence_called THEN 1 ELSE 0"));
  assert.ok(migration.includes("sequence_last"));
  assert.ok(migration.includes("WHEN r.deleted_at IS NULL")===false);
  assert.ok(migration.includes("IF next_number>999999"));
  assert.ok(migration.includes("IF serial_number>999999"));
});
test("retains the existing report identity format, all record ACLs and school prefix",()=>{
  assert.ok(migration.includes("CREATE OR REPLACE FUNCTION public.generate_report_number(target_report_id uuid)"));
  assert.ok(migration.includes("SECURITY DEFINER SET search_path TO 'public'"));
  assert.ok(migration.includes("upper(coalesce(prefix,'SCH'))"));
  assert.ok(migration.includes("coalesce(nullif(yname,''),to_char(current_date,'YYYY'))"));
  assert.ok(migration.includes("lpad(serial_number::text,6,'0')"));
  assert.doesNotMatch(migration,/\bdelete\s+from\s+(?:public\.)?(?:students|student_reports|subject_results)|\bdrop\s+table\b/i);
});
test("existing SBA and individual/bulk report paths use the same fixed generator",()=>{
  assert.ok(sourceSave.includes("public.generate_report_number(rid)"));
  assert.ok(sourceBulk.includes("public.generate_report_number(r.id)"));
  assert.ok(sbaSource.includes("public.save_report_card("));
  assert.ok(ui.includes("report_version")&&ui.includes("expected_version"));
});
test("new school template installer applies 0106 automatically",()=>{
  assert.ok(installer.includes('reconcile_once_recorded "0106_report_number_monotonic_sequence" "$DIR/0106_report_number_monotonic_sequence.sql"'));
  assert.ok(migration.includes("app.schema_migrations(version)"));
  assert.ok(migration.includes("ON CONFLICT DO NOTHING"));
});
