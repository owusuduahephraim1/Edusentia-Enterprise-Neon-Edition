import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verify,monitor} from '../scripts/verify-platform-recovery.mjs';
const now=Date.parse('2026-12-30T03:10:00Z');
const date=m=>new Date(now+m*60000).toISOString();
const expected={project:'qa-project',branch:'br-main'};
const inv={...expected,master:'edusentia',registered:201,distinctDatabases:201,verifiedTargets:201,
  templateLocked:true,latestRegistration:date(-120),checkedAt:date(0)};
const snap={id:'snap-qa',source_branch_id:'br-main',timestamp:date(-15),created_at:date(-14),expires_at:date(3000)};
test('more than 150 registrations and no school sessions',()=>{
  const result=verify(inv,[snap,{...snap,timestamp:date(-25)}],expected,now);
  assert.equal(result.registered,201);
  assert.equal(result.point,date(-15));
  assert.ok(!JSON.stringify(result).includes(snap.id));
});
for(const [label,delta] of Object.entries({
  'wrong project':{project:'qa-other'},'wrong branch':{branch:'br-other'},'wrong database':{master:'other'},
  'open template':{templateLocked:false},'empty registry':{registered:0,distinctDatabases:0,verifiedTargets:0},
  'missing database':{verifiedTargets:200},'duplicate database':{distinctDatabases:200},
  'old inventory':{checkedAt:date(-6)},'registration after snapshot':{latestRegistration:date(-1)}
}))test(label,()=>assert.throws(()=>verify({...inv,...delta},[snap],expected,now)));
for(const [label,delta] of Object.entries({
  'foreign snapshot':{source_branch_id:'br-other'},'no data timestamp':{timestamp:null},
  'old recovery point with recent creation':{timestamp:date(-62)},'future point':{timestamp:date(2)},
  'expired':{expires_at:date(-1)},'expires too soon':{expires_at:date(60)},'invalid expiry':{expires_at:'bad'}
}))test(label,()=>assert.throws(()=>verify(inv,[{...snap,...delta}],expected,now),/NO_RECENT/));
test('protected check does not require tenant connections, account impersonation or mutations',()=>{
 const sql=readFileSync('scripts/platform-recovery.sql','utf8');
 assert.doesNotMatch(sql,/\b(?:insert|update|delete|alter|drop|grant|revoke|limit|set_config|set_request_context|backup_exports)\b/i);
 assert.doesNotMatch(readFileSync('scripts/check-backup-freshness.sh','utf8'),/limit\s+150/i);
 assert.match(sql,/pg_catalog.pg_database/);
 const wf=readFileSync('.github/workflows/platform-recovery-check.yml','utf8');
 assert.match(wf,/environment: edusentia-platform-recovery/);
 assert.match(wf,/github.ref == 'refs\/heads\/main'/);
 assert.ok(!wf.split('  inventory:')[0].includes('secrets.'));
});

test('daily monitoring never satisfies the stricter production release gate',()=>{
 const older={...snap,timestamp:date(-90),created_at:date(-89)};
 assert.equal(monitor(inv,[older],expected,now),201);
 assert.throws(()=>verify(inv,[older],expected,now),/NO_RECENT/);
 for(const change of [{source_branch_id:'br-other'},{expires_at:date(-1)},{timestamp:date(-1441)},{timestamp:date(1)}])
   assert.throws(()=>monitor(inv,[{...snap,...change}],expected,now));
 assert.throws(()=>monitor({...inv,verifiedTargets:200},[snap],expected,now));
 assert.throws(()=>monitor({...inv,templateLocked:false},[snap],expected,now));
});
