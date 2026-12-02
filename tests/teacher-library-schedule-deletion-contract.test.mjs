import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read=path=>fs.readFileSync(new URL("../"+path,import.meta.url),"utf8");
const sql=read("database/reference-compat/0098_teacher_library_schedule_and_deletion.sql");
const ui=read("frontend/teacher-planning-library.js");
const worker=read("worker/src/teaching-library.ts");
const ci=read(".github/workflows/teacher-planning-library-ci.yml");
const install=read("database/reference-compat/install-operational-parity.sh");
const verify=read("database/reference-compat/verify-teacher-library-readonly.sql");

test("Neon migration protects permanent deletion and draft-only rescheduling through a single tenant-scoped RPC",()=>{
  assert.match(sql,/CREATE OR REPLACE FUNCTION public\.teaching_library_record_manage/);
  assert.match(sql,/LANGUAGE plpgsql SECURITY DEFINER/);
  assert.match(sql,/v_tenant uuid := app\.current_tenant_id\(\)/);
  assert.match(sql,/v_actor uuid := auth\.uid\(\)/);
  assert.match(sql,/p_action='plan_delete'/);
  assert.match(sql,/p_action='scheme_authorize'/);
  assert.match(sql,/p_action='scheme_finalize'/);
  assert.match(sql,/v_plan\.status NOT IN \('draft','changes_requested'\)/);
  assert.match(sql,/v_scheme\.teacher_profile_id<>v_actor/);
  assert.match(sql,/v_plan\.teacher_profile_id<>v_actor/);
  assert.match(sql,/public\.teaching_library_assigned\(v_plan\.class_id,v_plan\.subject_id\)/);
  assert.match(sql,/p\.scheme_id=v_id/);
  assert.match(sql,/v_key IS DISTINCT FROM p_payload->>'expected_key'/);
  assert.match(sql,/INSERT INTO public\.teaching_library_deletion_audit/);
  assert.match(sql,/WHERE p\.id=v_id AND p\.tenant_id=v_tenant/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.teaching_library_record_manage\(text,jsonb\) FROM PUBLIC/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.teaching_library_record_manage\(text,jsonb\)/);
  assert.doesNotMatch(sql,/GRANT DELETE ON/);
});
test("Weekly schedule changes are validated on server, keep principal-approved plans immutable, and create an audit event",()=>{
  for(const condition of ["v_expected<>v_plan.version",
    "v_plan.status NOT IN ('draft','changes_requested')",
    "jsonb_array_length(v_days) NOT BETWEEN 1 AND 5",
    "to_char(v_date,'FMDay')","v_date > v_begin+6",
    "IF v_date=ANY(v_seen)","v_date<=v_prior_date",
    "lesson_content=v_content","version=version+1",
    "schedule_changed","length(v_content::text)>18000"])
    assert.ok(sql.includes(condition),"Missing schedule server guard: "+condition);
  assert.match(sql,/jsonb_set\(v_plan\.lesson_content,'\{daily_sessions\}',v_days\)/);
  assert.match(sql,/v_plan\.teacher_profile_id<>v_actor/);
  assert.match(sql,/Another lesson already uses the new first day/);
});
test("Scheme deletion requires server-authorized tenant key, R2 deletion and head absence before metadata deletion",()=>{
  assert.match(worker,/\/api\/teaching-library\/delete\/scheme/);
  assert.match(worker,/callRecordManage\(sql,ctx,"scheme_authorize",\{id\}\)/);
  assert.match(worker,/const scope="tenants\/"\+ctx\.tenantId\+"\/teaching-library\/schemes\/"/);
  const start=worker.indexOf('if(method==="POST"&&path==="/api/teaching-library/delete/scheme")');
  const end=worker.indexOf("const mode=path.match(",start);
  assert.ok(start>0&&end>start);
  const block=worker.slice(start,end);
  const deleted=block.indexOf("await env.OBJECTS.delete(key)");
  const verified=block.indexOf("await env.OBJECTS.head(key)");
  const finalized=block.indexOf('callRecordManage(sql,ctx,"scheme_finalize"');
  assert.ok(deleted<verified&&verified<finalized,
    "R2 deletion and absence verification must precede database finalization");
  assert.match(block,/metadata_delete_failed/);
});
test("Only authorized, explicitly confirmed UI actions can delete an owned draft or its unreferenced scheme",()=>{
  assert.match(ui,/data-scheme-delete/);
  assert.match(ui,/data-lesson-delete/);
  assert.match(ui,/data-lesson-reschedule/);
  assert.match(ui,/async function deleteSavedPlan/);
  assert.match(ui,/async function deleteSavedScheme/);
  assert.match(ui,/async function rescheduleSavedPlan/);
  assert.match(ui,/DELETE PERMANENTLY/);
  assert.match(ui,/LEADERSHIP CONFIRMATION/);
  assert.match(ui,/Linked|referenced by/);
  assert.match(ui,/\/api\/teaching-library\/delete\/scheme/);
  assert.match(ui,/action\("plan_delete"/);
  assert.match(ui,/action\("schedule_update"/);
  assert.match(ui,/expected_version:plan\.version/);
  assert.match(ui,/Original|removed day/);
  assert.match(ui,/if\(!response\?\.result\?\.deleted\)/);
  assert.match(ui,/state\.scheme===id/);
});
test("Release installer and disposable PostgreSQL CI include the exact new migration and ACL check",()=>{
  assert.match(install,/0098_teacher_library_schedule_and_deletion/);
  assert.match(ci,/database\/reference-compat\/0098_teacher_library_schedule_and_deletion\.sql/);
  assert.match(ci,/tests\/fixtures\/teacher-library-postgres-weekly-deletion-test\.sql/);
  assert.match(verify,/0098_teacher_library_schedule_and_deletion/);
  assert.match(verify,/teaching_library_record_manage\(text,jsonb\)/);
});
