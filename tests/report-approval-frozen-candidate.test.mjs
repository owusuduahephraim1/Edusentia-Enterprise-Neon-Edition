import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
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
