// Synthetic-only 167MB/93-object staging R2 round-trip; NEVER target production.
// Run ONLY from protected teacher-library-staging GitHub Actions after QA credentials,
// bucket ownership and Worker CPU cap have been independently verified.
import assert from "node:assert/strict";
import {randomBytes,createCipheriv,createDecipheriv,createHash} from "node:crypto";
import {mkdtemp,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {performance} from "node:perf_hooks";

const BUCKET="edusentia-teacher-library-staging";
const COUNT=93;
const TOTAL_ENCRYPTED=167_369_898;
const MAGIC=Buffer.from("NISB2");
const OVERHEAD=MAGIC.length+12+16;
const KEY=randomBytes(32); // Test-only key. Never read production backup secrets.
const hash=b=>createHash("sha256").update(b).digest("hex");
function encrypt(original){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",KEY,iv);
  return Buffer.concat([MAGIC,iv,cipher.update(original),cipher.final(),cipher.getAuthTag()]);
}
function decrypt(sealed){
  assert.ok(sealed.subarray(0,5).equals(MAGIC),"Synthetic payload header mismatch");
  const cipher=createDecipheriv("aes-256-gcm",KEY,sealed.subarray(5,17));
  cipher.setAuthTag(sealed.subarray(sealed.length-16));
  return Buffer.concat([cipher.update(sealed.subarray(17,-16)),cipher.final()]);
}
function wrangler(args){
  return execFileSync("npx",["wrangler","r2","object",...args],{
    encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:120000,
    env:{...process.env,WRANGLER_SEND_METRICS:"false"}
  });
}
function objectName(key){return BUCKET+"/"+key;}
async function selfTest(){
  const original=randomBytes(4096),sealed=encrypt(original);
  assert.equal(sealed.length,original.length+OVERHEAD);
  assert.equal(hash(decrypt(sealed)),hash(original));
  const bytes=TOTAL_ENCRYPTED-COUNT*OVERHEAD;
  const each=Math.floor(bytes/COUNT),extra=bytes%COUNT;
  assert.equal(COUNT*each+extra+COUNT*OVERHEAD,TOTAL_ENCRYPTED);
  console.log(JSON.stringify({status:"offline_self_test_passed",objects:COUNT,total_encrypted_bytes:TOTAL_ENCRYPTED}));
}
if(process.argv.includes("--self-test")){
  await selfTest();
}else{
  const run=String(process.env.GITHUB_RUN_ID||"");
  const attempt=String(process.env.GITHUB_RUN_ATTEMPT||"");
  if(!/^[0-9]{3,20}$/.test(run)||!/^[0-9]{1,5}$/.test(attempt))
    throw Error("Refusing R2 work without an authenticated GitHub Actions run identity");
  const event=String(process.env.GITHUB_EVENT_NAME||"");
  const qaBranch=event==="pull_request"?process.env.GITHUB_HEAD_REF:process.env.GITHUB_REF_NAME;
  if(!["pull_request","workflow_dispatch"].includes(event)||
     qaBranch!=="fix/backup-verify-cpu-resumable-20261206")
    throw Error("Refusing R2 work outside the approved draft QA branch and event");
  if(!process.env.CLOUDFLARE_API_TOKEN||process.env.CLOUDFLARE_API_TOKEN.length<20||!process.env.CLOUDFLARE_ACCOUNT_ID)
    throw Error("Protected staging Cloudflare credentials are required");
  const prefix="qa/backup-verification-stress/"+run+"-"+attempt+"/";
  const work=await mkdtemp(join(tmpdir(),"eds-r2-qa-"));
  const uploaded=[],inventory=[];
  const began=performance.now();
  let verifiedBytes=0,cleanupFailures=0;
  try{
    const rawTotal=TOTAL_ENCRYPTED-COUNT*OVERHEAD;
    const base=Math.floor(rawTotal/COUNT),extra=rawTotal%COUNT;
    for(let i=0;i<COUNT;i++){
      const original=randomBytes(base+(i<extra?1:0));
      const sealed=encrypt(original),key=prefix+"object-"+String(i).padStart(3,"0")+".sealed";
      assert.equal(sealed.length,original.length+OVERHEAD);
      const path=join(work,"upload.sealed");
      await writeFile(path,sealed);
      // Never upload to the production R2 bucket; QA prefix never contains tenant IDs.
      wrangler(["put",objectName(key),"--file",path,"--content-type","application/octet-stream","--remote","--force"]);
      uploaded.push(key);
      inventory.push({key,size:sealed.length,original_size:original.length,digest:hash(original)});
    }
    assert.equal(inventory.reduce((n,item)=>n+item.size,0),TOTAL_ENCRYPTED);
    for(const item of inventory){
      const path=join(work,"download.sealed");
      await rm(path,{force:true});
      wrangler(["get",objectName(item.key),"--file",path,"--remote"]);
      const encrypted=await readFile(path);
      assert.equal(encrypted.length,item.size,"Staging R2 object length mismatch");
      const original=decrypt(encrypted);
      assert.equal(original.length,item.original_size);
      assert.equal(hash(original),item.digest,"Decrypted synthetic object checksum mismatch");
      verifiedBytes+=encrypted.length;
    }
    assert.equal(verifiedBytes,TOTAL_ENCRYPTED);
    console.log(JSON.stringify({
      status:"REAL_STAGING_R2_SYNTHETIC_ROUNDTRIP_PASSED",
      bucket:BUCKET,objects:COUNT,encrypted_bytes:verifiedBytes,
      wall_seconds:Math.round((performance.now()-began)/1000),
      limitation:"R2 remote PUT/GET and Node-side decrypt SHA-256 ONLY; not Worker CPU and not a database restore."
    }));
  }finally{
    for(const key of uploaded){
      try{wrangler(["delete",objectName(key),"--remote","--force"]);}catch{cleanupFailures++;}
    }
    await rm(work,{recursive:true,force:true});
    if(cleanupFailures){
      // Retain the prefix and count for operator cleanup. No secret is printed.
      console.error(JSON.stringify({status:"STAGING_QA_CLEANUP_REQUIRED",bucket:BUCKET,prefix,unconfirmed_deletes:cleanupFailures}));
      process.exitCode=1;
    }else if(uploaded.length)console.log(JSON.stringify({status:"STAGING_QA_CLEANUP_OK",objects_removed:uploaded.length}));
  }
}