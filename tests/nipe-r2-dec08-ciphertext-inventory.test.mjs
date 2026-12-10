import test from 'node:test';
import assert from 'node:assert/strict';
import {checkInventory,validateProductionUrl} from '../scripts/nipe-r2-dec08-ciphertext-inventory.mjs';
const prefix='tenants/9830da5f-6b7c-4dc4-8920-1a57bc8df242/system-backups/full/20261208T19171100000000000000001/';
const backup={id:'0a86c3fd-27a2-4b2f-bfd5-fa308c2f93d1',status:'completed',backup_type:'full',encrypted:true,verification_status:'passed',backup_key:'20261208T19171100000000000000001',expires_at:'2027-01-07T19:17:11.284Z',manifest_path:'full/20261208T19171100000000000000001/manifest.json.nisb',database_path:'full/20261208T19171100000000000000001/database/database.json.gz.nisb',storage_bytes:'30',encrypted_count:2,recovery_passed:true};
const source=['index.json','manifest.json.nisb','database/database.json.gz.nisb','assets/one.nisb','assets/two.nisb'].map(key=>({key:prefix+key,size:10}));
const args={tenantId:'9830da5f-6b7c-4dc4-8920-1a57bc8df242',backup,source,destination:[],now:new Date('2026-12-10T12:00:00Z')};
test('production host, runtime role and TLS are pinned',()=>{
  const valid='postgresql://edusentia_runtime:fake@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia';
  assert.equal(validateProductionUrl(valid).searchParams.get('sslmode'),'require');
  for(const v of ['',valid.replace('edusentia_runtime','edusentia_owner'),
    valid.replace('ep-green-night-b5ctawee','ep-wrong'),
    valid.replace('/edusentia','/edusentia_nis_000001'),
    valid+'?sslmode=disable'])assert.throws(()=>validateProductionUrl(v));
});
test('valid source metadata only is NOT a recovered replica',()=>{
  const result=checkInventory(args);
  assert.equal(result.sourceObjects,5);
  assert.equal(result.recoveryCopyComplete,false);
  assert.equal(result.byteForByteReadbackVerified,false);
  assert.equal(result.independentPhysicalRestoreVerified,false);
});
test('complete destination metadata only is not a checksum restore',()=>{
  const result=checkInventory({...args,destination:source});
  assert.equal(result.recoveryCopyComplete,true);
  assert.equal(result.byteForByteReadbackVerified,false);
});
test('unknown backup, missing manifest, invalid key or missing rehearsal fail closed',()=>{
  assert.throws(()=>checkInventory({...args,backup:{...backup,id:'ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96'}}));
  assert.throws(()=>checkInventory({...args,source:source.slice(1)}));
  assert.throws(()=>checkInventory({...args,backup:{...backup,recovery_passed:false}}));
  assert.throws(()=>checkInventory({...args,source:[...source.slice(0,4),{key:prefix+'../x',size:10}]}));
});
test('extra or divergent recovery object metadata fails closed',()=>{
  assert.throws(()=>checkInventory({...args,destination:[{key:prefix+'unapproved',size:10}]}));
  assert.throws(()=>checkInventory({...args,destination:[{key:source[0].key,size:11}]}));
});
