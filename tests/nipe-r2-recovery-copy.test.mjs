import test from 'node:test';
import assert from 'node:assert/strict';
import {plan,validateFiles,compareFiles,copyAndVerify} from '../scripts/nipe-r2-recovery-copy.mjs';
const cfg={tenantId:'00000000-0000-4000-8000-000000000001',
backupId:'00000000-0000-4000-8000-000000000002',
backupKey:'20261206T16154500000000000000001',
accountId:'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',count:2};
const files=['index.json','manifest.json.nisb','database/database.json.gz.nisb',
'storage/student-photos/a.nisb','storage/staff-photos/b.nisb'];
const p=plan(cfg);

test('tenant-scoped source and destination are fixed and exact',()=>{
  assert.match(p.source,/^src:edusentia-enterprise-neon\/tenants\//);
  assert.match(p.destination,/^dst:edusentia-nipe-disaster-recovery\/tenants\//);
  assert.equal(p.required,5);
});
test('rejects forged UUID, path traversal, invalid counts',()=>{
  assert.throws(()=>plan({...cfg,tenantId:'../../prod'}));
  for(const backupKey of ['../x','path/name','bad name','x','x\\y'])
    assert.throws(()=>plan({...cfg,backupKey}));
  assert.throws(()=>plan({...cfg,count:-1}));
});
test('requires exactly source encrypted database + manifest + index + inventory',()=>{
  validateFiles(files,p);
  assert.throws(()=>validateFiles(files.slice(1),p));
  assert.throws(()=>validateFiles([...files.slice(0,-1),'index.json'],p));
  assert.throws(()=>validateFiles(['../x',...files.slice(1)],p));
});
test('rejects changed or unexpected destination filenames',()=>{
  compareFiles(files,[...files].reverse());
  assert.throws(()=>compareFiles(files,[...files.slice(0,-1),'extra']));
});
test('readback acceptance is ciphertext-only, never a restore claim',()=>{
  let dest=[]; const calls=[];
  const run=(args)=>{
    calls.push(args);
    if(args[0]==='lsf')return (args[1]===p.source?files:dest).join('\n')+'\n';
    if(args[0]==='size')return JSON.stringify({count:5,bytes:1000});
    if(args[0]==='copy'){assert.ok(args.includes('--immutable'));dest=[...files];return '';}
    if(args[0]==='check'){assert.ok(args.includes('--download'));return '';}
    throw Error('Unknown mock command');
  };
  const result=copyAndVerify(cfg,{},run);
  assert.equal(result.status,'ciphertext-copy-content-verified');
  assert.equal(result.full_restore_completed,false);
  assert.equal(result.separate_account,false);
  assert.equal(calls.filter(x=>x[0]==='check').length,1);
});
test('failed ciphertext readback forbids a successful receipt',()=>{
  let dest=[];
  const run=(args)=>{
    if(args[0]==='lsf')return (args[1]===p.source?files:dest).join('\n')+'\n';
    if(args[0]==='size')return JSON.stringify({count:5,bytes:1000});
    if(args[0]==='copy'){dest=[...files];return '';}
    if(args[0]==='check')throw Error('Tampered bytes detected');
  };
  assert.throws(()=>copyAndVerify(cfg,{},run),/Tampered bytes detected/);
});
