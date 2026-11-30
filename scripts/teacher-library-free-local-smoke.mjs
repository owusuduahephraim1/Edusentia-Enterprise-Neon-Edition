// No-cost R2 emulator integration smoke. No TinyFish, Cloudflare credentials,
// Neon database, remote Workers, or production/student records are required.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {spawnSync} from "node:child_process";

const bucket="edusentia-teacher-library-staging";
const cwd=path.join(process.cwd(),"worker");
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),"edusentia-teacher-local-"));
const state=path.join(scratch,"storage");
const runner=process.platform==="win32"?"npx.cmd":"npx";
function local(args){
  assert.ok(args.includes("--local"),"R2 operations must be local");
  assert.ok(!args.includes("--remote")&&!args.includes("deploy"),"Remote deployment denied");
  const result=spawnSync(runner,["--no-install","wrangler",...args],{
    cwd,encoding:"utf8",timeout:30000,
    env:{...process.env,CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:""}
  });
  if(result.status!==0)throw new Error("Wrangler local R2 failed: "+
    args.slice(0,4).join(" ")+"\n"+String(result.stderr||"").slice(-1800)+
    "\n"+String(result.stdout||"").slice(-900));
}
try{
  const config=JSON.parse(fs.readFileSync(path.join(cwd,"wrangler.jsonc"),"utf8"));
  const staging=config.env?.staging;
  assert.equal(staging?.r2_buckets?.find(x=>x.binding==="OBJECTS")?.bucket_name,bucket);
  assert.ok(!staging.r2_buckets.some(x=>x.remote===true));
  assert.deepEqual(staging.triggers?.crons,[]);
  assert.equal(staging.ai,undefined);
  const name=bucket+"/qa/teacher-library/free-local-integration.txt";
  const original=path.join(scratch,"original.txt");
  const retrieved=path.join(scratch,"retrieved.txt");
  const text="Synthetic Teacher Library R2 test. No school, student, or production data.\n";
  fs.writeFileSync(original,text,{mode:0o600});
  const localOptions=["--local","--persist-to",state];
  local(["r2","object","put",name,"--file",original,"--content-type","text/plain",...localOptions]);
  local(["r2","object","get",name,"--file",retrieved,...localOptions]);
  assert.deepEqual(fs.readFileSync(retrieved),fs.readFileSync(original));
  local(["r2","object","delete",name,"--force",...localOptions]);
  const gone=spawnSync(runner,["--no-install","wrangler","r2","object","get",name,
    "--file",path.join(scratch,"deleted.txt"),...localOptions],{
      cwd,encoding:"utf8",timeout:30000,
      env:{...process.env,CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:""}
    });
  assert.notEqual(gone.status,0,"Deleted local R2 object must not be retrievable");
  console.log("TEACHER_LIBRARY_LOCAL_R2_PUT_GET_COMPARE_DELETE=PASS");
  console.log("LOCAL_ONLY_NO_CLOUDFLARE_TOKEN_OR_TINYFISH=PASS");
}finally{
  fs.rmSync(scratch,{recursive:true,force:true});
}
