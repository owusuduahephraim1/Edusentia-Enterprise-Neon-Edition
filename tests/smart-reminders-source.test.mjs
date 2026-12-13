import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=(p)=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const sql=read("database/reference-compat/0110_smart_reminder_preview.sql");
const server=read("worker/src/smart-reminders.ts");
const ui=read("frontend/app.js");

test("class teacher only, weekday and closure-aware reminders do not convert unmarked to absent",()=>{
  assert.match(sql,/v_role='class_teacher'/);
  assert.match(sql,/c\.class_teacher_id=v_actor/);
  assert.match(sql,/extract\(isodow FROM v_day\)::int BETWEEN 1 AND 5/);
  assert.match(sql,/public\.school_closures/);
  assert.match(sql,/attendance_date=v_day/);
  assert.match(sql,/student_attendance_entries a/);
  assert.match(sql,/tally\.expected_count>0 AND tally\.marked_count<tally\.expected_count/);
  assert.match(sql,/st\.status='active'/);
  assert.match(sql,/Incomplete attendance register/);
  assert.match(sql,/missingCount/);
  assert.doesNotMatch(sql,/INSERT INTO public\.student_attendance_entries/i);
});
test("SBA tasks require saved scores and genuinely missing components",()=>{
  assert.match(sql,/sba_entry_scopes/);
  assert.match(sql,/sc.tenant_id=app.current_tenant_id\(\)/);
  assert.match(sql,/assessment_score_entries se/);
  assert.match(sql,/progress\.last_saved_at IS NOT NULL/);
  assert.match(sql,/progress\.incomplete_count > 0/);
  assert.match(sql,/ac\.scheme_id=sc\.scheme_id AND ac\.required/);
  assert.equal((sql.match(/sr\.scheme_id=sc\.scheme_id/g)||[]).length,2);
  assert.match(sql,/public\.can_score_class_subject_scope/);
  assert.match(sql,/sub\.status IN \('draft','changes_requested'\)/);
  assert.match(sql,/interval '24 hours'/);
  assert.doesNotMatch(sql,/INSERT INTO public\.assessment_score_entries/i);
});
test("API requires an authenticated teacher-scoped request, is read-only and fails closed by default",()=>{
  assert.match(server,/request\.method!=="GET"/);
  assert.match(server,/ctx\.role!=="class_teacher"&&ctx\.role!=="subject_teacher"/);
  assert.match(server,/env\.SMART_REMINDERS_ENABLED!=="true"/);
  assert.match(server,/tenantTx<any\[\]>/);
  assert.match(server,/public\.smart_reminder_preview\(\)/);
  assert.match(read("worker/src/routes.ts"),/handleSmartReminders\(request,env,sql,ctx,requestId\)/);
  for(const name of ["DATABASE_URL","PAYSTACK_SECRET_KEY","RESEND_API_KEY"])assert.ok(!server.includes(name));
});
test("only minimal metadata is returned by the SEC DEFINER function",()=>{
  assert.match(sql,/SECURITY DEFINER/);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.smart_reminder_preview\(\) FROM PUBLIC/);
  assert.match(sql,/GRANT EXECUTE ON FUNCTION public\.smart_reminder_preview\(\) TO edusentia_worker_runtime/);
  assert.doesNotMatch(sql,/student_name|admission_no|raw_score|guardian_name|student_id'|password/i);
});
test("current Notification Centre presents task CTA without changing stored notification workflows",()=>{
  assert.match(ui,/Needs attention/);
  assert.match(ui,/data-smart-reminder/);
  assert.match(ui,/item\?\.view==="attendance"\|\|item\?\.view==="sba_scores"/);
  assert.match(ui,/certified\("list_notifications"/);
  assert.match(ui,/certified\("mark_notifications_read"/);
  const client=read("frontend/api-client.js");
  assert.match(client,/smartReminders:\(\)=>request\("\/api\/smart-reminders"\)/);
});
test("future and existing tenant schema rollout requires an explicit owner-approved flag",()=>{
  const installer=read("database/reference-compat/install-operational-parity.sh");
  assert.match(installer,/SMART_REMINDERS_SCHEMA_RELEASE_APPROVED:-false/);
  assert.match(installer,/run_once "0110_smart_reminder_preview"/);
  assert.ok(installer.indexOf('0105_universal_five_component_sba')<
    installer.indexOf('0110_smart_reminder_preview'));
});
test("weekday/weekend clocks are isolated to synthetic CI and absent from deployment SQL",()=>{
  const qa=read("scripts/smart-reminders-qa-clock.mjs");
  const workflow=read(".github/workflows/smart-academic-reminders-qa.yml");
  assert.match(qa,/smart_reminder_preview_weekday_test/);
  assert.match(qa,/smart_reminder_preview_weekend_test/);
  assert.match(workflow,/node scripts\/smart-reminders-qa-clock\.mjs/);
  assert.doesNotMatch(sql,/smart_reminder_preview_(weekday|weekend)_test/);
});
test("all environments keep smart reminders off until explicitly approved",()=>{
  const wrangler=JSON.parse(read("worker/wrangler.jsonc"));
  assert.equal(wrangler.vars.SMART_REMINDERS_ENABLED,"false");
  assert.equal(wrangler.env.staging.vars.SMART_REMINDERS_ENABLED,"false");
});
