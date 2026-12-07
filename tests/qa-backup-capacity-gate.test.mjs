import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {capacityEnvelope,assessConfiguredCapacity} from "../scripts/qa-backup-capacity-gate.mjs";
test("10 schools have an optimistic 32h bound on the dedicated two-minute queue",()=>{
 const r=capacityEnvelope(10);
 assert.equal(r.optimistic_hours,32);
 assert.equal(r.theoretical_within_72h,true);
 assert.equal(r.measured_72h_sla_certified,false);
});
test("staging-only two-stage experiment is not a production capacity certificate",()=>{
 const r=capacityEnvelope(10,2);
 assert.equal(r.optimistic_hours,16);
 assert.equal(r.capacity_with_20pct_planning_reserve,true);
 assert.equal(r.measured_72h_sla_certified,false);
});
test("18 schools fit the optimistic 20% planning reserve, 19 do not",()=>{
 assert.equal(capacityEnvelope(18).optimistic_hours,57.6);
 assert.equal(capacityEnvelope(18).capacity_with_20pct_planning_reserve,true);
 assert.equal(capacityEnvelope(19).capacity_with_20pct_planning_reserve,false);
 assert.equal(capacityEnvelope(23).theoretical_within_72h,false);
});
test("actual repo gates disable automatic staging cron and production two-stage override",()=>{
 const r=assessConfiguredCapacity();
 assert.equal(r.max_production_schools_at_20pct_planning_reserve,18);
 assert.equal(r.production.cron_minutes,2);
 assert.equal(r.notification_schedule_unchanged,true);
 assert.equal(r.verification_cron_dedicated,true);
 assert.equal(r.status,"CAPACITY_SLA_NOT_CERTIFIED");
 assert.equal(r.admission_release_authorized,false);
 assert.equal(r.production_batch_size_changed,false);
});
test("unreviewed production two-stage setting rejected",()=>{
 const config=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
 config.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING="2";
 assert.throws(()=>assessConfiguredCapacity({config}),/not allowed/);
});
