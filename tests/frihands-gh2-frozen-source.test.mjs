import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
 FROZEN_SOURCE,FROZEN_WORKER_TREE,FEC_REGISTRATION,BASELINE_VERSION,
 EXPECTED_FILES,candidateSourceInvariant
} from "../scripts/frihands-gh2-build-frozen-candidate.mjs";
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
test("candidate is reconstructed from the frozen successful applicant release, not current head",()=>{
 assert.equal(FROZEN_SOURCE,"a99447274d9ddabd3a925049c6926878c095fe02");
 assert.equal(FROZEN_WORKER_TREE,"46e97c37fccb566f34fe2a9997e7cdd86ea71231");
 assert.equal(BASELINE_VERSION,"80d5bb58-0f65-4818-8832-0a0c962b24ca");
 assert.equal(FEC_REGISTRATION,"86857f8a-f3d4-4335-9d0c-efd45111ae21");
 assert.deepEqual(EXPECTED_FILES,[
  "worker/src/applicant-onboarding.ts","worker/src/subscription-billing.ts",
  "worker/src/types.ts","worker/wrangler.jsonc"
 ]);
});
test("source of truth remains disabled and production R2/crons stay fixed",()=>{
 assert.equal(cfg.name,"edusentia-enterprise-neon-api","Worker name mismatch");
 assert.equal(cfg.r2_buckets?.[0]?.binding,"OBJECTS","Worker R2 binding mismatch");
 assert.equal(cfg.r2_buckets?.[0]?.bucket_name,"edusentia-enterprise-neon","Worker R2 bucket mismatch");
 assert.deepEqual(cfg.triggers?.crons,["*/5 * * * *","0 2 * * *"],"Production cron mismatch");
 assert.equal(candidateSourceInvariant(cfg),true);
 const patch={...cfg,vars:{...cfg.vars,PAYSTACK_MODE:"live"}};
 assert.throws(()=>candidateSourceInvariant(patch),/UNEXPECTED_PAYMENT_FLAG/);
 assert.throws(()=>candidateSourceInvariant({...cfg,r2_buckets:[{binding:"OBJECTS",bucket_name:"wrong"}]}),/ORIGINAL_RESOURCES_DRIFT/);
 assert.throws(()=>candidateSourceInvariant({...cfg,triggers:{crons:[]}}),/ORIGINAL_RESOURCES_DRIFT/);
});
test("frozen candidate gate is dry-run-only without a transaction or version upload",()=>{
 const workflow=fs.readFileSync(".github/workflows/frihands-gh2-frozen-worker-dryrun.yml","utf8");
 assert.match(workflow,/ref: a99447274d9ddabd3a925049c6926878c095fe02/);
 assert.match(workflow,/frihands-gh2-build-frozen-candidate\.mjs/);
 assert.match(workflow,/npx wrangler deploy --dry-run/);
 assert.match(workflow,/git -C candidate diff --name-only/);
 assert.match(workflow,/tests\/frihands-live-ghs2-checkout-behavior\.test\.mjs/);
 assert.doesNotMatch(workflow,/versions upload|versions deploy|--env production|transaction\/initialize|curl -X POST|PAYSTACK_MODE=live|paystack-live-verification/);
});
