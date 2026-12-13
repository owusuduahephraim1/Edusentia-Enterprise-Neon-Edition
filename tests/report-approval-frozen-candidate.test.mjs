import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const builder=readFileSync(new URL("../scripts/report-approval-frozen-candidate.mjs",import.meta.url),"utf8");
import {approvedRouteOverlay} from "../scripts/report-approval-frozen-candidate.mjs";
const source=readFileSync(new URL("../worker/src/routes.ts",import.meta.url),"utf8");
const start='  if(method==="POST"&&p==="/api/settings/report-publication"){';
const next='  if(method==="POST"&&p==="/api/settings/school"){';
const begin=source.indexOf(start),end=source.indexOf(next,begin+start.length);
const frozen=source.slice(0,begin)+source.slice(end);
test("only the new tenant publication policy route is allowed as a frozen commercial overlay",()=>{
  assert.ok(begin>0&&end>begin);
  assert.equal(approvedRouteOverlay(source,frozen),source);
});
test("unreviewed changes to existing billing/tenant route source are rejected",()=>{
  assert.throws(()=>approvedRouteOverlay(source,frozen.replace("handleSchoolBilling","replaceBillingHandlers")),/UNREVIEWED_ROUTE_SOURCE_DIFF/);
});
test("optional policy must be role-, MFA-, tenant- and audit-protected",()=>{
  assert.throws(()=>approvedRouteOverlay(source.replace(start+'\n    requireRole(ctx,["system_admin"]);',start+'\n    requireRole(ctx,["subject_teacher"]);'),frozen),/MISSING_POLICY_GUARD/);
  assert.throws(()=>approvedRouteOverlay(source.replace("report.publication_policy.updated","not-audited"),frozen),/MISSING_POLICY_GUARD/);
});

test("protected Worker modules are pinned to the last successful owner reset deployment",()=>{
  assert.ok(builder.includes("3e6b3c70adabe622271ee72fe9bdb8eb24b5c0bb"));
  assert.ok(builder.includes("LAST_APPROVED_WORKER_MODULE_DRIFT"));
  assert.ok(builder.includes("LAST_APPROVED_PRODUCTION_ROUTE_DRIFT"));
  assert.ok(builder.includes("worker/src/subscription-billing.ts"));
  assert.ok(builder.includes("worker/src/platform-email-notifications.ts"));
  assert.ok(builder.includes("worker/src/school-password-reset.ts"));
});
