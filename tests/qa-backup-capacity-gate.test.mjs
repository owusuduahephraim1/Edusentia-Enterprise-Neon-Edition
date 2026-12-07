import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {capacityEnvelope,assessConfiguredCapacity} from "../scripts/qa-backup-capacity-gate.mjs";
test("10 schools take at least 80 hours at one 96-stage job per 5-minute Cron",()=>{
 const r=capacityEnvelope(10);
 assert.equal(r.optimistic_hours,80);
 assert.equal(r.theoretical_within_72h,false);
 assert.equal(r.measured_72h_sla_certified,false);
});
test("staging-only two-stage experiment is not a production capacity certificate",()=>{
 const r=capacityEnvelope(10,2);
 assert.equal(r.optimistic_hours,40);
 assert.equal(r.capacity_with_20pct_planning_reserve,true);
 assert.equal(r.measured_72h_sla_certified,false);
});
test("even optimistic 72 hours for 9 schools has no safety margin",()=>{
 assert.equal(capacityEnvelope(9).optimistic_hours,72);
 assert.equal(capacityEnvelope(9).capacity_with_20pct_planning_reserve,false);
 assert.equal(capacityEnvelope(7).capacity_with_20pct_planning_reserve,true);
 assert.equal(capacityEnvelope(8).capacity_with_20pct_planning_reserve,false);
});
test("actual repo gates disable automatic staging cron and production two-stage override",()=>{
 const r=assessConfiguredCapacity();
 assert.equal(r.max_production_schools_at_20pct_planning_reserve,7);
 assert.equal(r.status,"CAPACITY_SLA_NOT_CERTIFIED");
 assert.equal(r.admission_release_authorized,false);
 assert.equal(r.production_batch_size_changed,false);
});
test("unreviewed production two-stage setting rejected",()=>{
 const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
 config.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING="2";
 assert.throws(()=>assessConfiguredCapacity({config}),/not allowed/);
});
