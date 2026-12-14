import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {smartPushPilotScope,approvedSmartPushPilotTeacher} from "../worker/src/smart-push-pilot.ts";
const read=x=>readFileSync(new URL("../"+x,import.meta.url),"utf8");

const tenantId="10000000-0000-4000-8000-000000000001";
const teacherId="10000000-0000-4000-8000-000000000020";
const otherId="10000000-0000-4000-8000-000000000030";
const make=(extra={})=>({
  SMART_REMINDERS_ENABLED:"true",SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:"true",
  SMART_PUSH_DELIVERY_ENABLED:"true",
  SMART_PUSH_PILOT_TENANT_ID:tenantId,SMART_PUSH_PILOT_TEACHER_USER_ID:teacherId,...extra
});
test("exact two-part owner pilot identity must be present and valid",()=>{
  assert.deepEqual(smartPushPilotScope(make()),{tenantId,userId:teacherId});
  for(const extra of [
    {SMART_PUSH_PILOT_TENANT_ID:""},
    {SMART_PUSH_PILOT_TEACHER_USER_ID:""},
    {SMART_PUSH_PILOT_TENANT_ID:"00000000-0000-0000-0000-000000000000"},
    {SMART_PUSH_PILOT_TEACHER_USER_ID:"00000000-0000-0000-0000-000000000000"},
    {SMART_PUSH_PILOT_TENANT_ID:"NIS-000001"},
    {SMART_PUSH_PILOT_TEACHER_USER_ID:"a".repeat(36)}
  ])assert.equal(smartPushPilotScope(make(extra)),null);
});
test("other tenants and other teachers are denied without external queries",()=>{
  const env=make();
  assert.equal(approvedSmartPushPilotTeacher(env,tenantId,teacherId),true);
  assert.equal(approvedSmartPushPilotTeacher(env,tenantId,otherId),false);
  assert.equal(approvedSmartPushPilotTeacher(env,otherId,teacherId),false);
  assert.equal(approvedSmartPushPilotTeacher(make({SMART_PUSH_PILOT_TENANT_ID:""}),tenantId,teacherId),false);
});
test("both production and staging configurations keep all send flags and pilot identities empty",()=>{
  const config=JSON.parse(read("worker/wrangler.jsonc"));
  for(const env of [config.vars,config.env.staging.vars]){
    assert.equal(env.SMART_REMINDERS_ENABLED,"false");
    assert.equal(env.SMART_PUSH_DEVICE_ENROLLMENT_ENABLED,"false");
    assert.equal(env.SMART_PUSH_DELIVERY_ENABLED,"false");
    assert.equal(env.SMART_PUSH_PILOT_TENANT_ID,"");
    assert.equal(env.SMART_PUSH_PILOT_TEACHER_USER_ID,"");
  }
});
test("preview, registration, logout, cron and sender all enforce the identical two-part pilot scope",()=>{
  const preview=read("worker/src/smart-reminders.ts");
  const enroll=read("worker/src/smart-push-enrollment.ts");
  const routes=read("worker/src/routes.ts");
  const dispatcher=read("worker/src/smart-push-dispatcher.ts");
  const sender=read("worker/src/fcm-http-v1.ts");
  assert.match(preview,/approvedSmartPushPilotTeacher\(env,ctx.tenantId,ctx.userId\)/);
  assert.match(enroll,/approvedSmartPushPilotTeacher\(env,ctx.tenantId,ctx.userId\)/);
  assert.match(routes,/approvedSmartPushPilotTeacher\(env,teacher.tenantId,teacher.userId\)/);
  assert.match(dispatcher,/smartPushPilotScope\(env\)/);
  assert.match(dispatcher,/tenant_id=\$\{pilot.tenantId\}::uuid/);
  assert.match(dispatcher,/proof.userId!==pilot.userId/);
  assert.match(sender,/!smartPushPilotScope\(env\)/);
});
