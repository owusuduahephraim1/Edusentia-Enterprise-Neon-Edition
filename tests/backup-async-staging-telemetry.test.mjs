import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source=fs.readFileSync("worker/src/backup-service.ts","utf8");
const dispatcher=source.slice(source.indexOf("export async function dispatchBackupVerificationJobs("));
const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));

test("backup verification stage telemetry only emits in exact isolated staging origin",()=>{
  assert.match(dispatcher,/const stagingTelemetry=env\.APP_ORIGIN==="https:\/\/edusentia-library-staging\.pages\.dev"/);
  assert.match(dispatcher,/if\(stagingTelemetry\)console\.info\(JSON\.stringify\(\{/);
  assert.match(dispatcher,/event:"qa_checkpoint_verified"/);
  assert.match(dispatcher,/event:"qa_checkpoint_failed"/);
  assert.match(dispatcher,/elapsed_wall_ms:Math\.round\(performance\.now\(\)-stageStarted\)/);
  assert.match(dispatcher,/event:"qa_stage_batch_wall_budget_reached"/);
  assert.match(dispatcher,/performance\.now\(\)-batchStarted>15000/);
  assert.equal(cfg.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,undefined);
  assert.equal(cfg.env.staging.vars.BACKUP_VERIFY_STAGE_BATCH_STAGING,"2");
  assert.deepEqual(cfg.env.staging.triggers.crons,[]);
});

test("checkpoint completion logs contain no user, object path, credential or school identity",()=>{
  const chunk=dispatcher.slice(dispatcher.indexOf("if(stagingTelemetry)console.info"),
    dispatcher.indexOf("}catch(err:any){",dispatcher.indexOf("if(stagingTelemetry)console.info")));
  for(const unsafe of ["userId","tenantCode","databaseName","backup_id","lease_token","backup_key",
                       "email","source_path","backup_path","SESSION_PEPPER"]){
    assert.ok(!chunk.includes(unsafe),"Sensitive Worker telemetry exposure: "+unsafe);
  }
  assert.match(chunk,/phase:claim\.phase/);
  assert.match(chunk,/stage_batch:stagesPerTick/);
});
