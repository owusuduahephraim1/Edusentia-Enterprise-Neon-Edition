// Conservative planning gate for the dedicated 2-minute verification queue.
// A model is NOT proof that real Workers can meet a 72-hour backup objective.
import assert from "node:assert/strict";
import fs from "node:fs";
import {fileURLToPath} from "node:url";
const EXPECTED_STAGES=96;
const CRON_MINUTES=2;
const TARGET_HOURS=72;
const MAX_SAFE_UTILIZATION=0.8; // reserved planning headroom for retries
export function capacityEnvelope(schools,stagesPerTick=1,{stages=EXPECTED_STAGES,tickMinutes=CRON_MINUTES,
  horizonHours=TARGET_HOURS,headroom=MAX_SAFE_UTILIZATION}={}){
  assert.ok(Number.isSafeInteger(schools)&&schools>=1&&schools<=10000,"Invalid school count");
  assert.ok(Number.isSafeInteger(stagesPerTick)&&[1,2].includes(stagesPerTick),
    "Only reviewed 1-stage or staging-only 2-stage batches are supported");
  assert.ok(Number.isSafeInteger(stages)&&stages>0&&
    Number.isSafeInteger(tickMinutes)&&tickMinutes>0&&
    horizonHours>0&&headroom>0&&headroom<1,"Invalid capacity model");
  const worstCaseFairRosterTicks=stages*Math.ceil(schools/stagesPerTick);
  const hours=worstCaseFairRosterTicks*tickMinutes/60;
  const theoreticalWithinTarget=hours<=horizonHours;
  const preservesPlanningHeadroom=hours<=horizonHours*headroom;
  return {schools,stages_per_backup:stages,stages_per_tick:stagesPerTick,
    cron_minutes:tickMinutes,optimistic_hours:hours,target_hours:horizonHours,
    theoretical_within_72h:theoreticalWithinTarget,
    capacity_with_20pct_planning_reserve:preservesPlanningHeadroom,
    observed_worker_invocations:0,observed_queue_retries:null,
    measured_72h_sla_certified:false,
    note:"Analytical lower bound only: excludes retries, backpressure, Worker CPU/memory, R2 latency and downtime"};
}
export function assessConfiguredCapacity({
  config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8")),
  worker=fs.readFileSync("worker/src/backup-service.ts","utf8"),
  cron=fs.readFileSync("worker/src/index.ts","utf8"),
  schools=10
}={}){
  assert.ok(config.triggers.crons.includes("*/5 * * * *"),
    "Existing production notification Cron must remain unchanged");
  assert.ok(config.triggers.crons.includes("*/2 * * * *"),
    "Dedicated production backup verification Cron is required");
  assert.equal(config.env?.staging?.triggers?.crons?.length,0,
    "Staging scheduled execution must remain off");
  assert.equal(config.env?.staging?.vars?.BACKUP_VERIFY_STAGE_BATCH_STAGING,"2",
    "Two-stage experiment must remain staging-only");
  assert.ok(!Object.hasOwn(config.vars,"BACKUP_VERIFY_STAGE_BATCH_STAGING"),
    "Two-stage override is not allowed in production configuration");
  assert.match(worker,/const stagesPerTick=env\.APP_ORIGIN==="https:\/\/edusentia-library-staging\.pages\.dev"/,
    "Staging-only two-stage gate missing");
  assert.match(worker,/BACKUP_VERIFY_STAGE_BATCH_STAGING==="2" \? 2 : 1/,
    "Production default of one stage lost");
  assert.match(cron,/controller\.cron==="\*\/5 \* \* \* \*"/);
  assert.match(cron,/controller\.cron==="\*\/2 \* \* \* \*"/);
  assert.match(worker,/select floor\(\$\{scheduledEpoch\}::bigint\/120\)/);
  const production=capacityEnvelope(schools,1);
  const stagingExperiment=capacityEnvelope(schools,2);
  const maxSchoolsAt20PctReserve=Math.max(...Array.from({length:25},(_,i)=>i+1)
    .filter(n=>capacityEnvelope(n,1).capacity_with_20pct_planning_reserve));
  return {status:"CAPACITY_SLA_NOT_CERTIFIED",scenario_schools:schools,
    production,stagingExperiment,max_production_schools_at_20pct_planning_reserve:maxSchoolsAt20PctReserve,
    notification_schedule_unchanged:true,verification_cron_dedicated:true,
    admission_release_authorized:false,production_batch_size_changed:false,
    live_staging_scheduler_enabled:false,
    required_next:"Run 2+ school staging Worker 96-stage verification, measure per-tick CPU/memory, skipped stages, retries and 72-hour completion under load"};
}
const invoked=process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1];
if(invoked){
  const report=assessConfiguredCapacity();
  console.log(JSON.stringify(report));
  if(process.argv.includes("--expect-not-certified"))
    assert.equal(report.status,"CAPACITY_SLA_NOT_CERTIFIED");
  else process.exitCode=2;
}
