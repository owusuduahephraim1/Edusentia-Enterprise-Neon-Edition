/**
 * Synthetic backup recovery test; no secrets, network, Cloudflare, or Neon.
 * Exercises AES-GCM backup wire format, 167,369,898 sealed object bytes,
 * 93 inventory objects, checkpoint restart, restore, and integrity failures.
 * This cannot substitute for real Cloudflare/R2 runtime or production restore QA.
 */
import assert from "node:assert/strict";
import { createCipheriv,createDecipheriv,createHash,randomBytes } from "node:crypto";
import { readFile,writeFile,mkdir,mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync,gunzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";

const COUNT=93,TARGET_BYTES=167_369_898,MAGIC=Buffer.from("NISB2");
const OVERHEAD=MAGIC.length+12+16;
const KEY=createHash("sha256").update("synthetic-ci-key-never-use-on-a-real-tenant").digest();
const digest=b=>createHash("sha256").update(b).digest("hex");
const pathOf=(dir,i)=>join(dir,"object-"+String(i).padStart(3,"0")+".sealed");
function encrypt(bytes){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",KEY,iv);
  return Buffer.concat([MAGIC,iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
}
function decrypt(bytes,key=KEY){
  assert.ok(bytes.subarray(0,5).equals(MAGIC),"NISB2 header");
  const d=createDecipheriv("aes-256-gcm",key,bytes.subarray(5,17));
  d.setAuthTag(bytes.subarray(bytes.length-16));
  return Buffer.concat([d.update(bytes.subarray(17,bytes.length-16)),d.final()]);
}
const root=await mkdtemp(join(tmpdir(),"edusentia-offline-qa-"));
const sealed=join(root,"sealed"),restored=join(root,"restored"),statePath=join(root,"checkpoint.json");
const started=performance.now(),cpuStart=process.cpuUsage();
try{
  await Promise.all([mkdir(sealed),mkdir(restored)]);
  const inventory=[],rawTotal=TARGET_BYTES-COUNT*OVERHEAD;
  const partSize=Math.floor(rawTotal/COUNT),remainder=rawTotal%COUNT;
  let encryptedTotal=0;
  for(let i=0;i<COUNT;i++){
    const original=randomBytes(partSize+(i<remainder?1:0));
    const ciphertext=encrypt(original);
    await writeFile(pathOf(sealed,i),ciphertext);
    inventory.push({index:i,length:original.length,sealed_length:ciphertext.length,sha256:digest(original),sealed_sha256:digest(ciphertext)});
    encryptedTotal+=ciphertext.length;
  }
  assert.equal(encryptedTotal,TARGET_BYTES);
  const fakeDb=Buffer.from(JSON.stringify({tables:{school_settings:[{synthetic:true}],students:[]}}));
  const dbCipher=encrypt(gzipSync(fakeDb));
  const manifest={kind:"synthetic_no_school_data",objects:inventory,database:{sha256:digest(fakeDb),row_counts:{school_settings:1,students:0}}};
  await writeFile(join(sealed,"db.sealed"),dbCipher);
  await writeFile(join(sealed,"manifest.sealed"),encrypt(Buffer.from(JSON.stringify(manifest))));
  await writeFile(statePath,JSON.stringify({status:"processing",next_object:0,checked_objects:0}));
  async function verifyAndRestore(abortAfter){
    const state=JSON.parse(await readFile(statePath,"utf8"));
    const m=JSON.parse(decrypt(await readFile(join(sealed,"manifest.sealed"))).toString());
    assert.equal(m.kind,"synthetic_no_school_data");
    const db=gunzipSync(decrypt(await readFile(join(sealed,"db.sealed"))));
    assert.equal(digest(db),m.database.sha256);
    const tables=JSON.parse(db.toString()).tables;
    for(const [name,count] of Object.entries(m.database.row_counts)) assert.equal(tables[name].length,count);
    for(let i=state.next_object;i<m.objects.length;i++){
      const item=m.objects[i],cipher=await readFile(pathOf(sealed,i));
      assert.equal(cipher.length,item.sealed_length);
      assert.equal(digest(cipher),item.sealed_sha256);
      const original=decrypt(cipher);
      assert.equal(original.length,item.length);
      assert.equal(digest(original),item.sha256);
      await writeFile(pathOf(restored,i),original);
      state.next_object=i+1;state.checked_objects++;
      await writeFile(statePath,JSON.stringify(state));
      if(i===abortAfter)throw Object.assign(new Error("synthetic interruption"),{code:"SIMULATED_KILL"});
    }
    assert.equal(state.checked_objects,COUNT);
    state.status="passed";
    await writeFile(statePath,JSON.stringify(state));
  }
  await assert.rejects(verifyAndRestore(16),e=>e.code==="SIMULATED_KILL");
  const interrupted=JSON.parse(await readFile(statePath,"utf8"));
  assert.equal(interrupted.status,"processing");
  assert.equal(interrupted.next_object,17);
  await verifyAndRestore(-1);
  const final=JSON.parse(await readFile(statePath,"utf8"));
  assert.equal(final.status,"passed");assert.equal(final.checked_objects,COUNT);
  for(const item of inventory){
    assert.equal(digest(await readFile(pathOf(restored,item.index))),item.sha256);
  }
  const authentic=await readFile(pathOf(sealed,0));
  const modified=Buffer.from(authentic);modified[100]^=1;
  assert.throws(()=>decrypt(modified),"tampering must fail");
  assert.throws(()=>decrypt(authentic,randomBytes(32)),"incorrect key must fail");
  const cpu=process.cpuUsage(cpuStart);
  console.log(JSON.stringify({
    name:"OFFLINE ONLY: 167MB AES-GCM synthetic recovery test",
    passed:true,encrypted_bytes:encryptedTotal,objects_verified:final.checked_objects,
    checkpoint_after_interruption:interrupted.next_object,
    restored_objects:COUNT,tampered_and_wrong_key_rejected:true,
    cpu_ms:Math.round((cpu.user+cpu.system)/1000),wall_ms:Math.round(performance.now()-started),
    limitation:"No actual Cloudflare Worker, R2, Neon, production tenant, or independent database import."
  }));
}finally{await rm(root,{recursive:true,force:true});}
