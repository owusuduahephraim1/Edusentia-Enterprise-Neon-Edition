import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {
  verifyNipePostmasterBranchAttestation,checkServerBranchEvidence,
  queryNeonBranchSql,SOURCE,DEST
} from '../scripts/nipe-neon-server-branch-attestation.mjs';
const env={
  NIS_PRODUCTION_SOURCE_URL:'postgresql://nipe_backup_readonly:synthetic-password@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia_nis_000001?sslmode=require',
  NIS_PRODUCTION_SOURCE_BRANCH_ID:SOURCE.branch,
  NIS_ISOLATED_DATABASE_URL:'postgresql://nipe_isolated_restore_20261208:synthetic-password@ep-soft-snow-b5pdbtl4.c-7.us-east-2.aws.neon.tech/edusentia_nis_real_recovery_20261208?sslmode=require',
  NIS_RECOVERY_TARGET_PROJECT_ID:'calm-grass-25059501',
  NIS_RECOVERY_TARGET_BRANCH_ID:DEST.branch,
  NIS_RECOVERY_TARGET_PROTECTED:'true'
};
const evidence=x=>JSON.stringify({branch:x.branch,database:x.database,login:x.role,context:'postmaster',origin:'configuration file'});
test('accepts postmaster-configured expected source and quarantine branch IDs',async()=>{
 const seen=[];
 const report=await verifyNipePostmasterBranchAttestation({env,query:async({pgEnv})=>{
   seen.push(pgEnv.PGDATABASE);
   return evidence(pgEnv.PGDATABASE===SOURCE.database?SOURCE:DEST);
 }});
 assert.deepEqual(seen,[SOURCE.database,DEST.database]);
 assert.equal(report.sqlBranchIdentityVerified,true);
 assert.equal(report.physicalRestorePerformed,false);
});
test('rejects source branch swapped for cloned snapshot even on familiar hostname',async()=>{
 const bad=JSON.parse(evidence(SOURCE));bad.branch='br-dawn-cherry-b5uqgagc';
 assert.throws(()=>checkServerBranchEvidence(JSON.stringify(bad),SOURCE),/SERVER_BRANCH_IDENTITY_MISMATCH/);
});
test('rejects missing server-setting context, spoofed value, or wrong database/login',()=>{
 const base=JSON.parse(evidence(DEST));
 for(const change of [{context:'user'},{origin:'session'},{login:'edusentia_owner'},
   {database:'edusentia_nis_000001'},{branch:'br-billowing-sun-b5jctvmk'}]){
   assert.throws(()=>checkServerBranchEvidence(JSON.stringify({...base,...change}),DEST),
    /SERVER_BRANCH_IDENTITY_MISMATCH/);
 }
});
test('incorrect target branch stops before any connection attempt',async()=>{
 let calls=0;
 await assert.rejects(verifyNipePostmasterBranchAttestation({
   env:{...env,NIS_RECOVERY_TARGET_BRANCH_ID:SOURCE.branch},
   query:async()=>{calls++;return evidence(SOURCE);}
 }),/NIS_ISOLATED_TARGET_PROVIDER_IDENTITY_REFUSED/);
 assert.equal(calls,0);
});
test('server-query process performs only parameterless SELECT and hides credentials',async()=>{
 const child=new EventEmitter(),stdout=new EventEmitter(),stderr=new EventEmitter();
 child.stdout=stdout;child.stderr=stderr;child.kill=()=>{};stderr.resume=()=>{};
 const runner=(exe,args,opts)=>{
   assert.equal(exe,'psql');assert.equal(args.at(-2),'-c');
   assert.match(args.at(-1),/^SELECT json_build_object/);
   assert.equal(opts.env.PGOPTIONS.includes('default_transaction_read_only=on'),true);
   assert.equal(args.join(' ').includes('synthetic-password'),false);
   queueMicrotask(()=>{
     stdout.emit('data',evidence(SOURCE));child.emit('close',0);
   });
   return child;
 };
 const txt=await queryNeonBranchSql({
   pgEnv:{PGHOST:'synthetic-host',PGUSER:SOURCE.role,
     PGDATABASE:SOURCE.database,PGPASSWORD:'synthetic-password'},
   spawnProcess:runner
 });
 assert.equal(checkServerBranchEvidence(txt,SOURCE),true);
});

test('missing postmaster Neon setting and synthetic session overrides fail closed',()=>{
 const source=JSON.parse(evidence(SOURCE));
 for(const changes of [
  {branch:null},{branch:'fake-branch'},{context:null},
  {origin:'session'},{origin:'database'}
 ]){
  assert.throws(()=>checkServerBranchEvidence(JSON.stringify({...source,...changes}),SOURCE),
   /NIS_NEON_SQL_SERVER_BRANCH_IDENTITY_MISMATCH/);
 }
});
