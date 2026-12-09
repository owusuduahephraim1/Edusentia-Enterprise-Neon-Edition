import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";

test("multi-school 72-hour SLA remains UNVERIFIED even with staging-only two-tenant batch",()=>{
  const result=JSON.parse(execFileSync(process.execPath,["scripts/backup-verification-capacity.mjs"],{encoding:"utf8"}));
  assert.equal(result.status,"CAPACITY_BOUND_CALCULATED_NOT_CERTIFIED");
  assert.equal(result.production_default_stages_per_tick,1);
  assert.equal(result.qa_experiment_stages_per_tick,2);
  assert.equal(result.staging_cron_enabled,false);
  assert.equal(result.safe_verified_multischool_capacity,null);
  assert.equal(result.maximum_schools_optimistic_72h_production,22);
  assert.equal(result.maximum_schools_optimistic_72h_staging,44);
  const find=(rows,n)=>rows.find(s=>s.schools===n);
  assert.equal(find(result.scenarios,1).theoretical_hours,3.2);
  assert.equal(find(result.scenarios,10).theoretical_hours,32);
  assert.equal(find(result.staging_scenarios,10).theoretical_hours,16);
  assert.equal(find(result.staging_scenarios,19).theoretical_hours,32);
  assert.equal(find(result.scenarios,10).within_72h_optimistic,true);
  assert.ok(result.caveats.some(s=>s.includes("NOT certified")));
});
