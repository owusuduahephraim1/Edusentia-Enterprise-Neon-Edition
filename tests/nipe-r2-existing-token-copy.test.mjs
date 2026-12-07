import test from 'node:test';
import assert from 'node:assert/strict';
import {plan,validateInventory,copyEncryptedArchive} from '../scripts/nipe-r2-existing-token-copy.mjs';
const config={
  tenantId:'00000000-0000-4000-8000-000000000001',
  backupId:'00000000-0000-4000-8000-000000000002',
  backupKey:'20261206T16154500000000000000001',
  accountId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  encryptedObjects:2
};
const SOURCE='edusentia-enterprise-neon', DEST='edusentia-nipe-disaster-recovery';
const prefix=plan(config).prefix;
const data=[
  ['index.json','index'],
  ['manifest.json.nisb','sealed-manifest'],
  ['database/database.json.gz.nisb','sealed-db'],
  ['storage/student-photos/a.nisb','sealed-file-a'],
  ['storage/staff-photos/b.nisb','sealed-file-b']
];
function fixture(){
  const source=new Map(data.map(([key,value])=>[prefix+key,Buffer.from(value)]));
  const dest=new Map(),writes=[];
  return {source,dest,writes,io:{
    async list(bucket,p){return [...(bucket===SOURCE?source:dest)].filter(([k])=>k.startsWith(p))
      .map(([key,val])=>({key,size:val.length}));},
    async get(bucket,key){const x=(bucket===SOURCE?source:dest).get(key);return x?Buffer.from(x):null;},
    async put(bucket,key,val){assert.equal(bucket,DEST);writes.push(key);dest.set(key,Buffer.from(val));}
  }};
}
test('enforces approved fixed prefix and archive count',()=>{
  const p=plan(config);
  assert.equal(p.expected,5);
  assert.match(p.prefix,/^tenants\/00000000-0000-4000-8000-000000000001\/system-backups\/full\//);
  assert.throws(()=>plan({...config,backupKey:'../escape'}));
  assert.throws(()=>plan({...config,tenantId:'not-uuid'}));
  assert.throws(()=>plan({...config,encryptedObjects:100001}));
});
test('validates required encrypted files and rejects traversal/duplicate',()=>{
  const p=plan(config),f=fixture();
  const objects=[...f.source].map(([key,val])=>({key,size:val.length}));
  assert.ok(validateInventory(objects,p).total>0);
  assert.throws(()=>validateInventory(objects.slice(1),p));
  assert.throws(()=>validateInventory([...objects.slice(0,4),objects[3]],p));
  assert.throws(()=>validateInventory([{key:prefix+'../bad',size:1},...objects.slice(1)],p));
});
test('copies full ciphertext and reads back each object without source writes',async()=>{
  const f=fixture();
  const result=await copyEncryptedArchive(config,f.io);
  assert.equal(result.status,'complete-ciphertext-readback');
  assert.equal(result.objects_verified,5);
  assert.equal(result.full_neon_restore_certified,false);
  assert.equal(f.writes.length,5);
  assert.deepEqual([...f.dest.keys()].sort(),[...f.source.keys()].sort());
});
test('supports previously copied identical objects without overwriting',async()=>{
  const f=fixture();f.dest.set(prefix+'index.json',Buffer.from('index'));
  const result=await copyEncryptedArchive(config,f.io);
  assert.equal(result.objects_verified,5);assert.equal(f.writes.length,4);
});
test('refuses overwrite when existing ciphertext differs',async()=>{
  const f=fixture();f.dest.set(prefix+'index.json',Buffer.from('TAMPERED'));
  await assert.rejects(copyEncryptedArchive(config,f.io),/Existing recovery bytes differ/);
  assert.equal(f.writes.length,0);
});
test('refuses incomplete remote write readback or extra destination',async()=>{
  const f=fixture();
  f.dest.set(prefix+'unrelated-object',Buffer.from('unexpected'));
  await assert.rejects(copyEncryptedArchive(config,f.io),/Unexpected existing recovery object/);
  f.dest.clear();
  f.io.put=async()=>{};
  await assert.rejects(copyEncryptedArchive(config,f.io),/remote SHA256 readback/);
});

test('one-time owner-authorized path rejects even identical preexisting recovery ciphertext',async()=>{
  const f=fixture();
  f.dest.set(prefix+'index.json',Buffer.from('index'));
  await assert.rejects(
    copyEncryptedArchive({...config,requireEmptyDest:true},f.io),
    /Recovery prefix must be empty/);
  assert.equal(f.writes.length,0);
});
