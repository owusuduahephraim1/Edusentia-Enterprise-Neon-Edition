import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateReadiness} from '../scripts/production-five-gates-live-audit.mjs';
const sample={
 backup:{matchingArchive:true,sourceObjects:96,recoveryObjects:96,
  sourceBytes:167510516,recoveryBytes:167510516,latestBackupVerified:false,
  passedIsolatedRestores:0,unfinishedRestores:1,offsiteRecorded:false},
 worker:{mode:'disabled',checkoutEnabled:false,merchantLiveApproved:false},
 email:{mx:true,spf:true,dmarc:true,dkimVerified:false,inboxDeliveryVerified:false},
 commercial:{enabledPrices:0,liveMerchantVerified:false,settlementReconciled:false,
 signedLiveWebhookVerified:false},
 engine:{productionFullSizeWorkerTest:false,twoStageLiveScheduler:false,
 privacyAuditEscrow:false,atomicCutoverRollback:false},
 security:{authenticatedRolesVerified:false,tenantIsolationVerified:false,accessGateVerified:false},
 release:{approvedReviewedCommit:false,protectedDeployPass:false,postDeployRoleSmokePass:false,
 rollbackTestPass:false}
};
test('ciphertext copy is not an authenticated isolated disaster restore',()=>{
 const r=evaluateReadiness(sample);
 assert.equal(r.status,'NO_GO');
 assert.equal(r.gates[0].passed,false);
 assert.equal(r.gates[0].evidence.encrypted_copy_verified,true);
 assert.equal(r.gates[0].evidence.latest_database_restore_verified,false);
});
test('no real payment orders or enabled prices cannot be labeled live ready',()=>{
 const r=evaluateReadiness(sample);
 assert.equal(r.gates[3].passed,false);
 assert.equal(r.gates[3].evidence.production_checkout_disabled,true);
});
test('DNS presence alone never proves inbox delivery, DKIM or tenant isolation',()=>{
 const r=evaluateReadiness(sample);
 assert.equal(r.gates[2].passed,false);
});
test('release pass requires complete independent technical prerequisites',()=>{
 const all=structuredClone(sample);
 all.backup.latestBackupVerified=true;
 all.backup.passedIsolatedRestores=1;
 all.backup.unfinishedRestores=0;
 all.backup.offsiteRecorded=true;
 Object.assign(all.engine,{productionFullSizeWorkerTest:true,twoStageLiveScheduler:true,
 privacyAuditEscrow:true,atomicCutoverRollback:true});
 Object.assign(all.email,{dkimVerified:true,inboxDeliveryVerified:true});
 Object.assign(all.security,{authenticatedRolesVerified:true,tenantIsolationVerified:true,
 accessGateVerified:true});
 Object.assign(all.commercial,{enabledPrices:6,liveMerchantVerified:true,
 settlementReconciled:true,signedLiveWebhookVerified:true});
 Object.assign(all.release,{approvedReviewedCommit:true,protectedDeployPass:true,
 postDeployRoleSmokePass:true,rollbackTestPass:true});
 const r=evaluateReadiness(all);
 assert.equal(r.status,'GO');
 assert.equal(r.passed_count,5);
 all.backup.passedIsolatedRestores=0;
 assert.equal(evaluateReadiness(all).status,'NO_GO');
});
