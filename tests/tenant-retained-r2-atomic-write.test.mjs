import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {makeTenantR2Adapters} from "../scripts/tenant-recovery-r2-provider.mjs";

test("private tenant recovery S3 adapters use conditional creates and refuse any overwrite",async()=>{
  const tenantId=randomUUID();
  const sourceBucket="edusentia-enterprise-neon",targetBucket="edusentia-platform-recovery";
  const env={
    EDUSENTIA_RECOVERY_CF_ACCOUNT_ID:"a".repeat(32),
    EDUSENTIA_RECOVERY_CF_API_TOKEN:"synthetic-metadata-token-not-real",
    EDUSENTIA_RECOVERY_SOURCE_PARENT_TOKEN:"synthetic-source-bearer-token",
    EDUSENTIA_RECOVERY_TARGET_PARENT_TOKEN:"synthetic-target-bearer-token",
    EDUSENTIA_RECOVERY_SOURCE_BUCKET:sourceBucket,
    EDUSENTIA_RECOVERY_TARGET_BUCKET:targetBucket,
    EDUSENTIA_RECOVERY_SOURCE_PARENT_ACCESS_KEY_ID:"synthetic-source-parent-id",
    EDUSENTIA_RECOVERY_TARGET_PARENT_ACCESS_KEY_ID:"synthetic-target-parent-id"
  };
  const data=new Map(),writes=[],minted=[];
  const fetcher=async (url,opts)=>{
    const path=url.split("/r2/buckets/")[1];
    if(path){
      const value=path.endsWith("/domains/managed")?{enabled:false}:
        path.endsWith("/domains/custom")?{domains:[]}:{name:path};
      return {status:200,json:async()=>({success:true,result:value})};
    }
    if(!url.endsWith("/r2/temp-access-credentials"))throw Error("Unexpected endpoint");
    const request=JSON.parse(opts.body);
    minted.push(request);
    return {status:200,json:async()=>({success:true,result:{
      accessKeyId:request.bucket===sourceBucket?"temporary-source":"temporary-target",
      secretAccessKey:"synthetic-secret-key",sessionToken:"synthetic-session"
    }})};
  };
  class HeadObjectCommand{constructor(input){this.input=input;}}
  class GetObjectCommand{constructor(input){this.input=input;}}
  class PutObjectCommand{constructor(input){this.input=input;}}
  class ListObjectsV2Command{constructor(input){this.input=input;}}
  class S3Client{
    constructor(opts){this.credentials=opts.credentials;}
    async send(command){
      const {Bucket,Key,IfNoneMatch}=command.input;
      const key=Bucket+"/"+Key;
      if(command instanceof PutObjectCommand){
        assert.equal(this.credentials.accessKeyId,"temporary-target");
        assert.equal(IfNoneMatch,"*","every protected recovery write must be atomic and create-only");
        if(data.has(key))throw {$metadata:{httpStatusCode:412}};
        data.set(key,Buffer.from(command.input.Body));
        writes.push(key);
        return {ETag:"synthetic-etag"};
      }
      if(command instanceof HeadObjectCommand){
        if(!data.has(key))throw {$metadata:{httpStatusCode:404}};
        return {ContentLength:data.get(key).length,ETag:"synthetic-etag"};
      }
      if(command instanceof GetObjectCommand){
        if(!data.has(key))throw {$metadata:{httpStatusCode:404}};
        const bytes=data.get(key);
        return {ContentLength:bytes.length,Body:{transformToByteArray:async()=>new Uint8Array(bytes)}};
      }
      if(command instanceof ListObjectsV2Command)return {Contents:[]};
      throw Error("Unexpected operation");
    }
  }
  const {source,target}=await makeTenantR2Adapters({
    env,tenantId,fetcher,
    clientModule:{S3Client,HeadObjectCommand,GetObjectCommand,
      PutObjectCommand,ListObjectsV2Command}
  });
  assert.equal(typeof source.put,"undefined","live bucket must not have a write method");
  assert.equal(typeof source.putNew,"undefined");
  assert.equal(typeof target.put,"function");
  assert.equal(typeof target.putNew,"function");
  assert.deepEqual(minted.map(x=>x.prefixes),[
    ["tenants/"+tenantId+"/"],["tenants/"+tenantId+"/"]
  ]);
  assert.deepEqual(minted.map(x=>x.actions),[
    ["HeadObject","GetObject","ListObjectsV2"],
    ["HeadObject","GetObject","ListObjectsV2","PutObject"]
  ]);
  assert.ok(minted.every(x=>!("permission" in x)));
  assert.ok(minted.every(x=>!x.actions.some(a=>/Delete|Copy|Admin/.test(a))),"No destructive object capabilities");
  const key="tenants/"+tenantId+"/student-photos/isolated.jpg";
  await target.put(key,new Uint8Array([1,2,3]),"image/jpeg");
  assert.deepEqual([...await target.get(key)],[1,2,3]);
  await assert.rejects(target.put(key,new Uint8Array([9,9,9]),"image/jpeg"),
    /RECOVERY_R2_AUTHORIZED_S3_OPERATION_FAILED/);
  assert.deepEqual([...await target.get(key)],[1,2,3],"original isolated bytes must remain unchanged");
  const manifest="tenants/"+tenantId+"/pg-archives/v1/"+randomUUID()+"/manifest.json";
  await target.putNew(manifest,new Uint8Array([7,8]));
  await assert.rejects(target.putNew(manifest,new Uint8Array([3,4])),
    /RECOVERY_R2_AUTHORIZED_S3_OPERATION_FAILED/);
  assert.deepEqual([...await target.get(manifest)],[7,8]);
  assert.equal(writes.length,2,"duplicate writes are not allowed");
});
