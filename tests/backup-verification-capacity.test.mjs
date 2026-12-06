import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";

test("current five-minute one-tenant verifier has no claimed 72h scale readiness",()=>{
  const result=JSON.parse(execFileSync(process.execPath,["scripts/backup-verification-capacity.mjs"],{
    encoding:"utf8"
  }));
  assert.equal(result.status,"CAPACITY_BOUND_CALCULATED_NOT_CERTIFIED");
  assert.equal(result.max_schools_within_72h_without_idle_time,9);
  assert.equal(result.safe_verified_multischool_capacity,null);
  const find=n=>result.scenarios.find(s=>s.schools===n);
  assert.equal(find(1).theoretical_hours,8);
  assert.equal(find(10).theoretical_hours,80);
  assert.equal(find(25).theoretical_hours,200);
  assert.equal(find(10).within_72h_optimistic,false);
  assert.ok(result.caveats.some(s=>s.includes("memory remain untested")));
});
