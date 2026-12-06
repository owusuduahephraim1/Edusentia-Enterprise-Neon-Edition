import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import JSZip from "jszip";
import {createCipheriv,createDecipheriv,createHash,randomBytes} from "node:crypto";
import {gzipSync,gunzipSync} from "node:zlib";

const sha256=data=>createHash("sha256").update(data).digest("hex");
const key=createHash("sha256").update("synthetic-only-qa-zip-key-never-use-for-real-school").digest();
const MAGIC=Buffer.from("NISB2");
function seal(original){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);
  return Buffer.concat([MAGIC,iv,cipher.update(original),cipher.final(),cipher.getAuthTag()]);
}
function unseal(sealed,secret=key){
  assert.ok(sealed.subarray(0,5).equals(MAGIC),"NISB2 payload required");
  const d=createDecipheriv("aes-256-gcm",secret,sealed.subarray(5,17));
  d.setAuthTag(sealed.subarray(-16));
  return Buffer.concat([d.update(sealed.subarray(17,-16)),d.final()]);
}
test("synthetic Edusentia ZIP contract reassembles manifest, database and 93 sealed R2 objects",async()=>{
  const source=fs.readFileSync("worker/src/restore-service.ts","utf8");
  const names=source.slice(source.indexOf("const RESTORABLE_TABLES=["),
    source.indexOf("] as const;")).match(/"([a-z_]+)"/g).map(x=>x.slice(1,-1));
  assert.equal(names.length,54);
  const zip=new JSZip(),backupKey="qa-only-zip-167mb-transfer-contract";
  const tables=Object.fromEntries(names.map(name=>[name,[]]));
  tables.school_settings=[{school_name:"Edusentia Synthetic ZIP QA School",tenant_code:"QA_000001"}];
  tables.profiles=[{id:"10000000-0000-4000-8000-000000000011",role:"system_admin",full_name:"QA Administrator"}];
  const authUsers=[{id:"10000000-0000-4000-8000-000000000011",email:"backup-qa@example.test"}];
  const database=Buffer.from(JSON.stringify({metadata:{format_version:2,schema_version:"7.4.0",
    backup_id:"11111111-1111-4111-8111-111111111111",backup_key:backupKey,
    auth_password_hashes_included:false},tables,auth_users:authUsers}));
  const dbCompressed=gzipSync(database);
  zip.file("database/database.json.gz.nisb",seal(dbCompressed),{binary:true});
  const bucketNames=["student-photos","staff-photos","school-branding","report-pdfs",
    "headteacher-signatures","report-card-templates","certificate-pdfs","certificate-templates"];
  const inventory=[],objectCounts=Object.fromEntries(bucketNames.map(x=>[x,0]));
  const originals=new Map();
  for(let i=0;i<93;i++){
    const path="object-"+String(i).padStart(3,"0")+".bin";
    const original=randomBytes(1024+i),relative="storage/student-photos/"+path+".nisb";
    originals.set(relative,original);
    const encrypted=seal(original);
    zip.file(relative,encrypted,{binary:true});
    inventory.push({source_bucket:"student-photos",source_path:path,
      backup_path:"full/"+backupKey+"/"+relative,content_type:"application/octet-stream",
      original_size:original.length,encrypted_size:encrypted.length,checksum:sha256(original)});
    objectCounts["student-photos"]++;
  }
  const rowCounts=Object.fromEntries(names.map(n=>[n,tables[n].length]));
  rowCounts.auth_users=authUsers.length;
  const manifest={format_version:2,schema_version:"7.4.0",backup_id:"11111111-1111-4111-8111-111111111111",
    backup_key:backupKey,generated_at:"2026-12-06T00:00:00Z",
    encryption:{algorithm:"AES-256-GCM",key_hint:sha256(key).slice(0,16),payload_format:"NISB2 + 12-byte IV + ciphertext/tag"},
    database:{path:"full/"+backupKey+"/database/database.json.gz.nisb",checksum:sha256(database),
      row_counts:rowCounts,compressed_size:dbCompressed.length,
      encrypted_size:seal(dbCompressed).length},
    storage:{buckets:bucketNames,object_counts:objectCounts,
      total_bytes:[...originals.values()].reduce((s,x)=>s+x.length,0),objects:inventory},
    auth_users:{count:1,password_hashes_included:false}};
  zip.file("manifest.json.nisb",seal(Buffer.from(JSON.stringify(manifest))),{binary:true});
  zip.file("RESTORE_README.txt","Synthetic QA only. No student, staff or production data.");
  const bytes=await zip.generateAsync({type:"nodebuffer",compression:"STORE"});
  const reconstructed=await JSZip.loadAsync(bytes,{checkCRC32:true});
  const m=JSON.parse(unseal(await reconstructed.file("manifest.json.nisb").async("nodebuffer")).toString());
  assert.equal(m.format_version,2);assert.equal(m.storage.objects.length,93);
  assert.equal(m.database.row_counts.auth_users,1);
  const db=gunzipSync(unseal(await reconstructed.file("database/database.json.gz.nisb").async("nodebuffer")));
  assert.equal(sha256(db),m.database.checksum);
  const payload=JSON.parse(db.toString());
  assert.equal(payload.metadata.backup_key,m.backup_key);
  for(const [table,count] of Object.entries(m.database.row_counts)){
    const rows=table==="auth_users"?payload.auth_users:payload.tables[table];
    assert.equal(rows.length,count,"Database snapshot inventory: "+table);
  }
  for(const item of m.storage.objects){
    const relative=item.backup_path.replace("full/"+m.backup_key+"/","");
    const sealed=await reconstructed.file(relative).async("nodebuffer");
    const original=unseal(sealed);
    assert.equal(original.length,item.original_size);
    assert.equal(sha256(original),item.checksum);
    assert.deepEqual(original,originals.get(relative));
  }
  const first=await reconstructed.file("storage/student-photos/object-000.bin.nisb").async("nodebuffer");
  const tampered=Buffer.from(first);tampered[100]^=1;
  assert.throws(()=>unseal(tampered),"Tampered encrypted object rejected");
  assert.throws(()=>unseal(first,randomBytes(32)),"Wrong key rejected");
  console.log(JSON.stringify({status:"SYNTHETIC_ZIP_CONTRACT_PASS",restore_tables:names.length,
    object_count:inventory.length,synthetic_students:payload.tables.students.length,
    limitation:"Offline ZIP wire-format verification, not actual Worker restoration or production backup."}));
});
