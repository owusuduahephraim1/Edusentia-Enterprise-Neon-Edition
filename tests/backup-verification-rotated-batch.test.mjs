import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Pure simulator matching the scoped SQL modulo window; NO database writes.
function windowFor(total,tick,batch){
  assert.ok(Number.isInteger(total)&&total>0);
  assert.ok(Number.isInteger(tick)&&tick>=0);
  assert.ok(batch===1||batch===2);
  const start=(tick*batch)%total;
  return Array.from({length:Math.min(total,batch)},(_,i)=>(start+i)%total);
}

test("QA batch rotation services every school without repeats inside a Cron tick",()=>{
  for(const schools of [1,2,3,5,9,10,18,19,25,101]){
    for(const batch of [1,2]){
      const cycle=Math.ceil(schools/batch);
      const visited=[];
      for(let tick=0;tick<cycle;tick++){
        const chosen=windowFor(schools,tick,batch);
        assert.equal(new Set(chosen).size,chosen.length);
        assert.ok(chosen.length<=batch);
        visited.push(...chosen);
      }
      assert.equal(new Set(visited).size,schools,"Every school must receive a stage in one full rotation");
      assert.ok(visited.every(n=>n>=0&&n<schools));
    }
  }
});

test("production default never takes the two-school path or adds Cron triggers",()=>{
  const worker=fs.readFileSync("worker/src/backup-service.ts","utf8");
  const conf=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.match(worker,/env\.APP_ORIGIN==="https:\/\/edusentia-library-staging\.pages\.dev"/);
  assert.match(worker,/env\.BACKUP_VERIFY_STAGE_BATCH_STAGING==="2" \? 2 : 1/);
  assert.match(worker,/limit \$\{stagesPerTick\}/);
  assert.match(worker,/order by mod\(a\.position-mod\(s\.tick\*\$\{stagesPerTick\}/);
  assert.equal(conf.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,undefined);
  assert.equal(conf.env.staging.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,"2");
  assert.deepEqual(conf.env.staging.triggers.crons,[]);
  assert.equal(conf.vars.PAYSTACK_MODE,"disabled");
  assert.equal(conf.env.staging.vars.PAYSTACK_MODE,"disabled");
  assert.notEqual(conf.env.staging.vars.BACKUP_ASYNC_VERIFY_ENABLED,"true");
});
