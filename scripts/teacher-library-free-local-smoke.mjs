// No-cost, credential-free Cloudflare Worker + R2 integration smoke.
// The database URL is deliberately loopback/unreachable. No pupil data, APIs,
// Cloudflare account, production Worker, or remote storage are accessed.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawn,spawnSync} from "node:child_process";

const stagingOrigin="https://edusentia-library-staging.pages.dev";
const bucket="edusentia-teacher-library-staging";
const port=Number(process.env.TEACHER_LOCAL_SMOKE_PORT||8797);
const root=process.cwd();
const cwd=path.join(root,"worker");
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"edusentia-teacher-local-"));
const localState=path.join(scratch,"r2-state");
const base="http://127.0.0.1:"+port;
const npx=process.platform==="win32"?"npx.cmd":"npx";
let logs="";
const record=data=>{logs=(logs+String(data)).slice(-8000);};
function assertNoRealCloudflareCredentials(){
  // Do not accidentally run against a remotely bound bucket, even when a CI
  // job has unrelated Cloudflare credentials in its environment.
  const cfg=JSON.parse(fs.readFileSync(path.join(cwd,"wrangler.jsonc"),"utf8"));
  const staging=cfg.env?.staging;
  assert.equal(staging?.r2_buckets?.find(b=>b.binding==="OBJECTS")?.bucket_name,bucket);
  assert.ok(!staging.r2_buckets.some(b=>b.remote===true),"Staging R2 must be local in this test");
  assert.deepEqual(staging.triggers?.crons,[]);
  assert.equal(staging.ai,undefined);
}
function invokeWrangler(args){
  assert.ok(!args.includes("--remote"),"Remote Cloudflare operations forbidden");
  assert.ok(!args.includes("deploy"),"Deployment forbidden in local integration smoke");
  const out=spawnSync(npx,["--no-install","wrangler",...args],{
    cwd,timeout:45_000,encoding:"utf8",env:{
      ...process.env,CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:""
    }
  });
  if(out.status!==0)throw new Error("Local Wrangler command failed: "+
    args.slice(0,5).join(" ")+"\n"+(out.stdout||"").slice(-1000)+"\n"+(out.stderr||"").slice(-2000));
  return out.stdout;
}
async function checkWorker(){
  const child=spawn(npx,[
    "--no-install","wrangler","dev","--env","staging","--local",
    "--ip","127.0.0.1","--port",String(port),"--persist-to",localState,
    "--var","DATABASE_URL:postgresql://qa:qa@127.0.0.1:6543/edusentia",
    "--var","SESSION_PEPPER:synthetic-local-only-01234567890123456789"
  ],{
    cwd,env:{...process.env,CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:""},
    stdio:["ignore","pipe","pipe"]
  });
  child.stdout?.on("data",record);
  child.stderr?.on("data",record);
  const request=async(p,options={})=>{
    const response=await fetch(base+p,{redirect:"error",signal:AbortSignal.timeout(4000),...options});
    let data=null;try{data=await response.json();}catch{}
    return {response,data};
  };
  try{
    let ready=false;
    for(let i=0;i<100;i++){
      if(child.exitCode!==null)break;
      try{const h=await request("/api/health");
        if([200,503].includes(h.response.status)&&h.data?.service==="edusentia-neon-api"){
          // The dummy loopback URL must NOT be connected to any database.
          assert.equal(h.response.status,503);
          assert.equal(h.data.database,false);
          assert.equal(h.data.storage,true);
          assert.match(h.data.version,/teacher-staging/);
          ready=true;break;
        }
      }catch{}
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    assert.ok(ready,"Local Worker did not become healthy enough for negative-path smoke:\n"+logs.slice(-3500));
    for(const p of [
      "/api/teaching-library/context",
      "/api/teaching-library/file?kind=resource&id=00000000-0000-4000-8000-000000000001"
    ]){
      const r=await request(p);
      assert.equal(r.response.status,401,"Unsigned users must not access "+p);
    }
    const originDenied=await request("/api/teaching-library/action/configure",{
      method:"POST",headers:{origin:"https://untrusted.example","content-type":"application/json"},
      body:'{"enabled":true}'
    });
    assert.equal(originDenied.response.status,403);
    const anon=await request("/api/teaching-library/action/configure",{
      method:"POST",headers:{origin:stagingOrigin,"content-type":"application/json"},
      body:'{"enabled":true}'
    });
    assert.equal(anon.response.status,401);
    const cors=await request("/api/teaching-library/context",{
      method:"OPTIONS",headers:{origin:stagingOrigin}
    });
    assert.equal(cors.response.status,204);
    assert.equal(cors.response.headers.get("access-control-allow-origin"),stagingOrigin);
    const untrusted=await request("/api/teaching-library/context",{
      method:"OPTIONS",headers:{origin:"https://untrusted.example"}
    });
    assert.equal(untrusted.response.status,204);
    assert.equal(untrusted.response.headers.get("access-control-allow-origin"),null);
    console.log("Local Cloudflare Worker authentication, CORS and isolated binding smoke PASS");
  }finally{
    if(child.exitCode===null){
      child.kill("SIGTERM");
      await Promise.race([
        new Promise(resolve=>child.once("exit",resolve)),
        new Promise(resolve=>setTimeout(resolve,1500))
      ]);
      if(child.exitCode===null)child.kill("SIGKILL");
    }
  }
}
function checkR2(){
  const key="qa/teacher-library/offline-test.txt";
  const object=bucket+"/"+key;
  const input=path.join(scratch,"r2-in.txt"),output=path.join(scratch,"r2-out.txt");
  const bytes=Buffer.from("Teacher Library local-only R2 object, not live pupil information.\n");
  fs.writeFileSync(input,bytes,{mode:0o600});
  const common=["--local","--persist-to",localState];
  invokeWrangler(["r2","object","put",object,"--file",input,"--content-type","text/plain",...common]);
  invokeWrangler(["r2","object","get",object,"--file",output,...common]);
  assert.deepEqual(fs.readFileSync(output),bytes);
  invokeWrangler(["r2","object","delete",object,"--force",...common]);
  // Deleted local objects must no longer be retrievable.
  const gone=spawnSync(npx,["--no-install","wrangler","r2","object","get",object,
    "--file",path.join(scratch,"deleted.txt"),...common],{
    cwd,timeout:45_000,encoding:"utf8",
    env:{...process.env,CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:""}
  });
  assert.notEqual(gone.status,0,"Deleted local R2 object must be inaccessible");
  console.log("Local Cloudflare R2 put/get/byte-compare/delete/negative-get PASS");
}
try{
  assertNoRealCloudflareCredentials();
  await checkWorker();
  checkR2();
  console.log("TEACHER_LIBRARY_FREE_OFFLINE_INTEGRATION=PASS");
}finally{
  fs.rmSync(scratch,{recursive:true,force:true});
}
