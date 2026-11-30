// Unauthenticated black-box staging checks; no production data, credentials, or pupil records.
import assert from "node:assert/strict";

export async function smoke(base,doFetch=fetch){
  const url=new URL(base);
  assert.equal(url.protocol,"https:","Staging Worker must use HTTPS");
  assert.ok(url.hostname.startsWith("edusentia-enterprise-neon-api-staging.")&&
    url.hostname.endsWith(".workers.dev"),"Must use the staging Worker, never production");
  const request=async (path,options)=>{
    const response=await doFetch(new URL(path,url),{
      redirect:"error",signal:AbortSignal.timeout(15000),...options
    });
    let body=null;
    try{body=await response.json();}catch{}
    return {response,body};
  };
  const health=await request("/api/health");
  assert.equal(health.response.status,200,"Staging Neon health should be healthy");
  assert.equal(health.body?.database,true,"Staging database must be accessible");
  assert.equal(health.body?.storage,true,"Staging R2 binding must exist");
  assert.match(String(health.body?.version||""),/teacher-staging/);

  for(const path of [
    "/api/teaching-library/context",
    "/api/teaching-library/file?kind=scheme&id=00000000-0000-4000-8000-000000000001"
  ]){
    const {response}=await request(path);
    assert.equal(response.status,401,"Unauthenticated Teacher Library data should be denied");
  }
  const origin="https://edusentia-library-staging.pages.dev";
  const body=JSON.stringify({enabled:true});
  const denied=await request("/api/teaching-library/action/configure",{
    method:"POST",headers:{"origin":"https://attacker.invalid","content-type":"application/json"},
    body
  });
  assert.equal(denied.response.status,403,"Wrong origin must be rejected");
  const notSignedIn=await request("/api/teaching-library/action/configure",{
    method:"POST",headers:{"origin":origin,"content-type":"application/json"},body
  });
  assert.equal(notSignedIn.response.status,401,"Allowed origin cannot bypass login");
  return {ok:true,checked:5,service:health.body.service};
}

if(process.argv[1]&&import.meta.url==="file://"+process.argv[1]){
  const base=process.env.TEACHER_STAGING_WORKER_URL;
  if(!base)throw Error("TEACHER_STAGING_WORKER_URL is required");
  const result=await smoke(base);
  process.stdout.write(JSON.stringify(result)+"\n");
}
