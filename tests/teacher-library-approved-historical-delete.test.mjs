import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");
const sql=read("database/reference-compat/0099_teacher_lesson_approved_historical_removal.sql");
const worker=read("worker/src/teaching-library.ts");
const ui=read("frontend/teacher-planning-library.js");
const ci=read(".github/workflows/teacher-planning-library-ci.yml");
const installer=read("database/reference-compat/install-operational-parity.sh");
const verification=read("database/reference-compat/verify-teacher-library-readonly.sql");

test("Approved-plan deletion is requested by the teacher and executed only after principal authorization",()=>{
  for(const line of ["v_role IN ('system_admin','principal')",
    "NOT public.teaching_library_assigned(v_plan.class_id,v_plan.subject_id)",
    "v_plan.teacher_profile_id<>v_actor",
    "IF NOT v_lead THEN",
    "p_action='request'",
    "p_action='resolve'",
    "status='rejected'",
    "status='completed'",
    "v_plan.status NOT IN ('draft','changes_requested')",
    "v_plan.version<>v_version"])
    assert.ok(sql.includes(line),"Missing permission, status or version guard: "+line);
  assert.match(sql,/CREATE TABLE IF NOT EXISTS public\.teaching_lesson_deletion_requests/);
  assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql,/GRANT (?:INSERT|UPDATE|DELETE|SELECT) ON TABLE public\.teaching_lesson_deletion_requests TO edusentia_worker_runtime/);
  assert.match(sql,/REVOKE ALL ON TABLE public\.teaching_lesson_deletion_requests FROM edusentia_worker_runtime/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.teaching_library_plan_removal\(text,jsonb\)/);
});
test("Historical group deletion is atomic and cannot span teachers, classes, subjects or scheme weeks",()=>{
  for(const part of [
    "v_first_teacher IS DISTINCT FROM v_plan.teacher_profile_id",
    "v_first_class IS DISTINCT FROM v_plan.class_id",
    "v_first_subject IS DISTINCT FROM v_plan.subject_id",
    "v_first_scheme IS DISTINCT FROM v_plan.scheme_id",
    "v_first_week IS DISTINCT FROM v_plan.week_number",
    "v_plan.version<>v_version",
    "IF v_id IS NULL OR v_id=ANY(v_ids)",
    "v_plan.status NOT IN ('draft','changes_requested')",
    "INSERT INTO public.teaching_library_deletion_audit",
    "FOREACH v_id IN ARRAY v_ids LOOP",
    "GET DIAGNOSTICS v_rows=ROW_COUNT"])
    assert.ok(sql.includes(part),"Missing atomicity, scope or guard: "+part);
  assert.match(sql,/plan_ids && v_ids/);
  assert.match(sql,/R[AE]ISE EXCEPTION 'Group deletion was not completed/);
});
test("Teacher UI exposes approved deletion requests and complete historical deletion with disclosure and leadership review",()=>{
  for(const keyword of [
    "Request permanent deletion","data-lesson-removal-request",
    "data-lesson-group-delete","Delete group permanently",
    "async function requestPlanRemoval",
    "async function deleteHistoricalGroup",
    "async function resolvePlanRemoval",
    "LEADERSHIP APPROVAL",
    "FINAL CONFIRMATION",
    "plan_removal_request",
    "plan_removal_resolve",
    "plans_delete_group",
    "deletionSnapshot(rows)",
    "roleReviewer()",
    "pendingRemovalFor(sorted)",
    "reviewerDeletionRequestsHtml"
  ])assert.ok(ui.includes(keyword),"Missing UI workflow: "+keyword);
  assert.match(ui,/data-lesson-removal-approve/);
  assert.match(ui,/data-lesson-removal-reject/);
  assert.match(ui,/teacher_profile_id===state\.context\?\.actor_id/);
  assert.match(ui,/Teacher Library/);
});
test("Worker merges school-authorized deletion requests into context and limits writes to privileged RPC",()=>{
  assert.match(worker,/callPlanRemoval\(sql,ctx,"list"\)/);
  assert.match(worker,/plan_removal_request:"request"/);
  assert.match(worker,/plan_removal_cancel:"cancel"/);
  assert.match(worker,/plan_removal_resolve:"resolve"/);
  assert.match(worker,/plans_delete_group:"delete_group"/);
  assert.match(worker,/public\.teaching_library_plan_removal/);
  assert.doesNotMatch(worker,/delete from public\.teaching_lesson_deletion_requests/i);
});
test("Production-compatible migration is installed and tested on disposable PostgreSQL",()=>{
  assert.match(installer,/0099_teacher_lesson_approved_historical_removal/);
  assert.match(ci,/0099_teacher_lesson_approved_historical_removal\.sql/);
  assert.match(ci,/teacher-library-postgres-approved-group-deletion-test\.sql/);
  assert.match(verification,/teaching_library_plan_removal\(text,jsonb\)/);
});
