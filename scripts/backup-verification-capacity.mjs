// Admission-capacity model for current single-stage five-minute Cron dispatcher.
// This reports an optimistic theoretical bound, NOT a verified SLA or scheduler.
import fs from "node:fs";
import assert from "node:assert/strict";

const worker=fs.readFileSync("worker/src/backup-service.ts","utf8");
const cron=fs.readFileSync("worker/src/index.ts","utf8");
const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const stagesPerBackup=96; // 1 manifest + 1 database + 93 R2 + 1 finalize.
const minutesBetweenTicks=5;
assert.match(worker,/exactly one tenant verification stage per Cron/);
assert.ok(worker.includes("limit 1`"));
assert.match(worker,/floor\(extract\(epoch from now\(\)\)\/300\)/);
assert.ok(cron.includes('controller.cron==="*/5 * * * *"'));
assert.ok(config.triggers.crons.includes("*/5 * * * *"));
assert.equal(config.env.staging.triggers.crons.length,0);
function estimate(schools){
  assert.ok(Number.isInteger(schools)&&schools>0);
  const minutes=stagesPerBackup*minutesBetweenTicks*schools;
  return {schools,stages_per_backup:stagesPerBackup,
    theoretical_minutes:minutes,theoretical_hours:minutes/60,
    within_72h_optimistic:minutes<=72*60};
}
const scenarios=[1,5,8,9,10,25,100].map(estimate);
assert.equal(estimate(1).theoretical_hours,8);
assert.equal(estimate(9).theoretical_hours,72);
assert.equal(estimate(10).within_72h_optimistic,false);
console.log(JSON.stringify({
  status:"CAPACITY_BOUND_CALCULATED_NOT_CERTIFIED",
  cron_minutes:minutesBetweenTicks,
  max_schools_within_72h_without_idle_time:9,
  safe_verified_multischool_capacity:null,
  caveats:[
    "One stage per Cron shared across all active schools; per-tenant lease/idle/failures add delays",
    "At 9 schools the 72h threshold has no safety margin",
    "The deployed async verifier feature is disabled; live Worker CPU and 128MB memory remain untested"
  ],
  scenarios
}));
