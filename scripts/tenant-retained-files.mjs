import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import {dirname,join} from "node:path";
import {validateProtectedObjectInventory,tenantObjectPrefix} from "./tenant-recovery-scope.mjs";

const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const chunkSize=8*1024*1024;
const maxFile=512*1024*1024;
const maxTotal=5*1024*1024*1024;
const maxManifest=48*1024*1024;
const maxParts=Math.ceil(maxManifest/chunkSize);

function versionPrefix(identity) {
  if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(identity.runId)) throw new Error("Invalid backup version");
  return tenantObjectPrefix(identity.tenantId)+"pg-archives/v1/"+identity.runId+"/files/";
}
function mac(key,data) {
  if(!/^[0-9a-f]{64}$/i.test(key)) throw new Error("Invalid manifest key");
  return createHmac("sha256",Buffer.from(key,"hex")).update("files-v1\0").update(data).digest("hex");
}

// Paths include the owner index so identical files do not collide on create-only writes.
async function writeParts(store,prefix,bytes) {
  const parts=[];
  for(let i=0;i<bytes.length;i+=chunkSize) {
    const part=bytes.subarray(i,i+chunkSize);
    const checksum=hash(part),key=prefix+parts.length;
    await store.putNew(key,part);
    if(hash(await store.get(key))!==checksum) throw new Error("Protected backup readback failed");
    parts.push(checksum);
  }
  return parts;
}
async function readParts(store,prefix,parts,size,limit) {
  if(!Number.isSafeInteger(size)||size<0||size>limit||!Array.isArray(parts)||parts.length!==Math.ceil(size/chunkSize))
    throw new Error("Invalid protected backup size");
  const bytes=Buffer.alloc(size);
  for(const [i,sum] of parts.entries()) {
    const part=await store.get(prefix+i);
    if(part.length!==Math.min(chunkSize,size-i*chunkSize)||hash(part)!==sum) throw new Error("Protected backup hash mismatch");
    bytes.set(part,i*chunkSize);
  }
  return bytes;
}
export async function retainFiles({identity,keys,source,store,manifestKey}) {
  const prefix=versionPrefix(identity);
  const {objectKeys}=validateProtectedObjectInventory(identity.tenantId,keys);
  const files=[];
  let total=0;
  for(const key of objectKeys) {
    const before=await source.head(key);
    if(!before?.etag||!Number.isSafeInteger(before.size)||before.size<0||before.size>maxFile||
       (total+=before.size)>maxTotal) throw new Error("Invalid source file metadata");
    const bytes=await source.get(key);
    if(bytes.length!==before.size) throw new Error("Incomplete source file");
    const parts=await writeParts(store,prefix+files.length+"/",bytes);
    const after=await source.head(key);
    if(after?.etag!==before.etag||after.size!==before.size) throw new Error("Protected source changed");
    files.push({key,size:bytes.length,parts});
  }
  const payload=Buffer.from(JSON.stringify({identity,files}));
  if(payload.length>maxManifest) throw new Error("Protected backup inventory too large");
  const parts=await writeParts(store,prefix+"inventory/",payload);
  const header=Buffer.from(JSON.stringify({size:payload.length,parts,mac:mac(manifestKey,payload)}));
  await store.putNew(prefix+"index",header);
  if(!header.equals(await store.get(prefix+"index"))) throw new Error("Incomplete protected backup manifest");
}
export async function restoreFiles({identity,keys,store,manifestKey,output}) {
  const prefix=versionPrefix(identity);
  const {objectKeys}=validateProtectedObjectInventory(identity.tenantId,keys);
  const header=await store.get(prefix+"index");
  if(header.length>2048) throw new Error("Invalid inventory header");
  const h=JSON.parse(Buffer.from(header));
  if(!Array.isArray(h.parts)||h.parts.length>maxParts) throw new Error("Invalid inventory parts");
  const payload=await readParts(store,prefix+"inventory/",h.parts,h.size,maxManifest);
  if(!/^[0-9a-f]{64}$/.test(h.mac)||!timingSafeEqual(Buffer.from(h.mac),Buffer.from(mac(manifestKey,payload))))
    throw new Error("Invalid protected backup signature");
  const m=JSON.parse(payload);
  if(!Object.keys(identity).every(k=>identity[k]===m.identity[k])||!Array.isArray(m.files)||
     m.files.length!==objectKeys.length) throw new Error("Protected backup scope mismatch");
  // Only publish into a new private directory in disposable isolation.
  await mkdir(output,{mode:0o700});
  let total=0;
  for(const [i,f] of m.files.entries()) {
    if(f.key!==objectKeys[i]||(total+=f.size)>maxTotal) throw new Error("Protected file inventory mismatch");
    const bytes=await readParts(store,prefix+i+"/",f.parts,f.size,maxFile);
    const dest=join(output,f.key);
    await mkdir(dirname(dest),{recursive:true,mode:0o700});
    await writeFile(dest,bytes,{flag:"wx",mode:0o600});
  }
  return {count:objectKeys.length,bytes:total};
}
