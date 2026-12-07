// Optimistic capacity bound for a dedicated two-minute verification queue.
// PRODUCTION remains one tenant stage per tick. A two-tenant staging experiment
// is OFF unless the async verifier is separately authorized. Not an SLA.
import fs from "node:fs";
import assert from "node:assert/strict";

const worker=fs.readFileSync("worker/src/backup-service.ts","utf8");
const cron=fs.readFileSync("worker/src/index.ts","utf8");
const types=fs.readFileSync("worker/src/types.ts","utf8");
const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
const stagesPerBackup=96; // 1 manifest + 1 database + 93 R2 objects + finalize
const minutesBetweenTicks=2;

assert.match(worker,/const stagesPerTick=env\.APP_ORIGIN==="https:\/\/edusentia-library-staging\.pages\.dev"/);
assert.match(worker,/BACKUP_VERIFY_STAGE_BATCH_STAGING==="2" \? 2 : 1/);
assert.ok(worker.includes("limit ${stagesPerTick}`"));
assert.match(worker,/select floor\(\$\{scheduledEpoch\}::bigint\/120\)/);
assert.ok(cron.includes('controller.cron==="*/5 * * * *"'));
assert.ok(cron.includes('controller.cron==="*/2 * * * *"'));
assert.ok(config.triggers.crons.includes("*/5 * * * *"));
assert.ok(config.triggers.crons.includes("*/2 * * * *"));
assert.equal(config.env.staging.triggers.crons.length,0);
assert.equal(config.env.staging.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,"2");
assert.equal(config.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,undefined);
assert.match(types,/BACKUP_VERIFY_STAGE_BATCH_STAGING\?: string/);

function estimate(schools,stagesPerTick=1){
  assert.ok(Number.isInteger(schools)&&schools>0);
  assert.ok(stagesPerTick===1||stagesPerTick===2);
  // Slowest fair pass through the active roster, no idle ticks or retries.
  // The result is still an OPTIMISTIC lower bound on real elapsed time.
  const ticksPerTenantStage=Math.ceil(schools/stagesPerTick);
  const minutes=stagesPerBackup*minutesBetweenTicks*ticksPerTenantStage;
  return {schools,stages_per_backup:stagesPerBackup,stages_per_tick:stagesPerTick,
    theoretical_minutes:minutes,theoretical_hours:minutes/60,
    within_72h_optimistic:minutes<=72*60};
}
const scenarios=[1,5,8,9,10,18,19,25,100].map(x=>estimate(x,1));
const stagingScenarios=[1,5,8,9,10,18,19,25,100].map(x=>estimate(x,2));
assert.equal(estimate(1).theoretical_hours,3.2);
assert.equal(estimate(10).theoretical_hours,32);
assert.equal(estimate(10,2).theoretical_hours,16);
assert.equal(estimate(19,2).theoretical_hours,32);
console.log(JSON.stringify({
  status:"CAPACITY_BOUND_CALCULATED_NOT_CERTIFIED",
  cron_minutes:minutesBetweenTicks,
  production_default_stages_per_tick:1,
  qa_experiment_stages_per_tick:2,
  staging_cron_enabled:false,
  safe_verified_multischool_capacity:null,
  maximum_schools_optimistic_72h_production:22,
  maximum_schools_optimistic_72h_staging:44,
  caveats:[
    "QA two-tenant batching requires explicit async feature authorization and exact staging origin",
    "Per-tenant lease, rotation, workload size, retry, CPU and memory overhead can worsen completion times",
    "At capacity threshold there is no safety margin, and the 72-hour target is NOT certified",
    "Production remains one stage per dedicated two-minute Cron, and the async feature is disabled"
  ],
  scenarios,
  staging_scenarios:stagingScenarios
}));
