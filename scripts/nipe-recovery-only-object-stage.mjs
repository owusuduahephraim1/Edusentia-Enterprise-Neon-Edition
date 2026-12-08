/**
 * Recovery-only object staging primitive, SYNTHETIC_TEST_ONLY.
 *
 * Uses an injected fake R2-compatible bucket in tests. No Cloudflare network,
 * credentials, live binding or production Worker integration is included.
 * A future executor must provider-verify a dedicated recovery-only bucket
 * before calling an adapted version of this code.
 *
 * Never deletes or lists live objects. Always reads the staged object back
 * and compares SHA-256 and the original byte length to the signed manifest.
 */
import {createHash} from "node:crypto";
import {PROTECTED_BUCKETS} from "./nipe-production-recovery-coverage.mjs";

const UUID=/^[a-z0-9]{8}-[a-z0-9-]{10,52}$/;
const SHA=/^[a-f0-9]{64}$/i;
const MAX_ITEMS=20000;
const MAX_ITEM_BYTES=536870912;
const MAX_TOTAL_BYTES=536870912;
const HEX=bytes=>createHash("sha256").update(bytes).digest("hex");

export class RecoveryObjectRefusal extends Error{
 constructor(code){super(code);this.name="RecoveryObjectRefusal";this.code=code;}
}
const refuse=code=>{throw new RecoveryObjectRefusal(code);};
const cleanPath=path=>{
 if(typeof path!=="string"||!path||path.length>900||path.startsWith("/")||
    path.includes("\\")||path.includes("\0")||
    /^[a-z]:/i.test(path)||/[\u0000-\u001f]/.test(path)||
    path.split("/").some(s=>!s||s==="."||s===".."))
  refuse("RECOVERY_OBJECT_PATH_INVALID");
 return path;
};
const owned=bytes=>Uint8Array.from(bytes);

export async function stageSyntheticObjects({
 mode,bucket,runId,objects,loadPlainObject
}={}){
 if(mode!=="SYNTHETIC_TEST_ONLY")refuse("PRODUCTION_OBJECT_WRITES_DISABLED");
 if(!bucket||typeof bucket.get!=="function"||typeof bucket.head!=="function"||
    typeof bucket.put!=="function"||
    !/^nipe-recovery-only-[0-9]{8}$/.test(bucket.bucketName??""))
  refuse("RECOVERY_BUCKET_CAPABILITY_NOT_VERIFIED");
 if(typeof runId!=="string"||!UUID.test(runId))refuse("RECOVERY_RUN_ID_INVALID");
 if(!Array.isArray(objects)||objects.length>MAX_ITEMS||
    typeof loadPlainObject!=="function")
  refuse("RECOVERY_OBJECT_INVENTORY_INVALID");
 const prefix="isolated-recovery/"+runId+"/";
 const names=new Set(),validated=[];let count=0,bytesRestored=0,declaredBytes=0;
 // Validate the complete destination inventory before writing even one item.
 // Invalid paths or duplicates must not create a partially populated bucket.
 for(const obj of objects){
  if(!obj||!PROTECTED_BUCKETS.includes(obj.source_bucket)||
     !SHA.test(obj.checksum??"")||
     !Number.isSafeInteger(obj.original_size)||obj.original_size<0||
     obj.original_size>MAX_ITEM_BYTES)
   refuse("RECOVERY_OBJECT_INVENTORY_INVALID");
  const original=cleanPath(obj.source_path);
  const key=prefix+obj.source_bucket+"/"+original.split("/").map(encodeURIComponent).join("/");
  if(names.has(key))refuse("RECOVERY_OBJECT_DUPLICATE");
  names.add(key);
  declaredBytes+=obj.original_size;
  if(declaredBytes>MAX_TOTAL_BYTES)refuse("RECOVERY_OBJECT_TOTAL_BYTES_EXCEEDED");
  validated.push({obj,key});
 }
 // A recovery prefix must be empty, avoiding overwrite of an earlier test.
 // This does not attest the *provider* bucket identity.
 for(const {key} of validated)if(await bucket.head(key))
   refuse("RECOVERY_OBJECT_ALREADY_EXISTS");
 for(const {obj,key} of validated){
  const bytes=await loadPlainObject(obj);
  if(!(bytes instanceof Uint8Array)||bytes.length!==obj.original_size||
     HEX(bytes)!==obj.checksum)
   refuse("RECOVERY_OBJECT_SOURCE_CHECKSUM_FAILED");
  await bucket.put(key,owned(bytes),{httpMetadata:{contentType:obj.content_type||"application/octet-stream"}});
  const fetched=await bucket.get(key);
  if(!fetched||typeof fetched.arrayBuffer!=="function")
   refuse("RECOVERY_OBJECT_READBACK_MISSING");
  const readback=new Uint8Array(await fetched.arrayBuffer());
  if(readback.length!==bytes.length||HEX(readback)!==obj.checksum)
   refuse("RECOVERY_OBJECT_READBACK_CHECKSUM_FAILED");
  count++;bytesRestored+=bytes.length;
 }
 return {
  status:"SYNTHETIC_RECOVERY_R2_READBACK_VERIFIED",
  objectsStaged:count,bytesStaged:bytesRestored,
  liveBucketTouched:false,productionBackupRestored:false,
  realRestorationCertified:false
 };
}
