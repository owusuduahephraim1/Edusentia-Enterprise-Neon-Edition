import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=path=>readFileSync(path,"utf8");
const active=read("docs/ACTIVE_APPLICANT_COMMERCIAL_RELEASE_SCOPE_2026-12-09.md");
const tracker=read("docs/EDUSENTIA_SUBSCRIPTION_RELEASE_TRACKER.md");
const historical=read("docs/MULTISCHOOL_LAUNCH_RELEASE_EVIDENCE_2026-12-05.md");
const vars=JSON.parse(read("worker/wrangler.jsonc")).vars;

test("active launch scope is only verified applicant onboarding and paid commercial onboarding",()=>{
 assert.match(active,/A\. Applicant email delivery and school onboarding/);
 assert.match(active,/B\. Full commercial school onboarding/);
 assert.match(active,/Gate A:\s*NO-GO/);
 assert.match(active,/Gate B:\s*NO-GO/);
 assert.match(tracker,/narrowed current engineering and launch preparation to/);
 assert.match(historical,/historical December 5 release requirement/i);
});
test("independent complete disaster recovery is deferred without deleting or waiving operating safeguards",()=>{
 assert.match(active,/Owner-deferred/);
 assert.match(active,/until renewed owner authorization/);
 assert.match(active,/Preserve all existing operational backup jobs/);
 assert.match(active,/mandatory backup, retention, breach-response or student-data safeguard/);
 assert.match(active,/this remains a documented continuity\/data-loss exposure/);
 assert.match(active,/privacy\/security reviewers/);
 assert.match(tracker,/independent complete disaster recovery is \*\*DEFERRED\*\*/i);
});
test("actual public release remains fail-closed even with the GHS 2 merchant test accepted",()=>{
 assert.equal(vars.SCHOOL_ACCESS_GATE_ENABLED,"false");
 assert.equal(vars.BILLING_CHECKOUT_ENABLED,"false");
 assert.equal(vars.PAYSTACK_MODE,"disabled");
 assert.equal(vars.PAYSTACK_LIVE_APPROVED,"false");
 assert.notEqual(vars.SCHOOL_APPLICANT_LOGIN_ENABLED,"true");
 assert.match(active,/merchant acceptance only/);
 assert.match(active,/no automatic activation merely because PRs merge/);
});
test("new release scope does not waive privacy, legal and financial acceptance",()=>{
 for(const term of ["LEGAL","SEC","MAIL","FIN/OPS","MFA","signed provider webhook","Nipe"])
  assert.ok(active.includes(term),"Missing safeguard: "+term);
});
