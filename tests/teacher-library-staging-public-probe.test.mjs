import test from "node:test";
import assert from "node:assert/strict";
import {probePublicStaging,PUBLIC_STAGING} from "../scripts/teacher-library-staging-public-probe.mjs";
const configSource="// synthetic staging frontend config in CI\n";
const json=(value,status=200)=>new Response(JSON.stringify(value),{
  status,headers:{"content-type":"application/json"}
});
test("unpublished staging is PENDING, never reported ready on network failures",async()=>{
  const r=await probePublicStaging({
    configSource,doFetch:async()=>{throw Error("not provisioned");}
  });
  assert.equal(r.status,"PENDING_STAGING_DEPLOYMENT");
  assert.deepEqual(r.checks,{
    workerHealth:false,workerAnonymousDenied:false,pagesMatchesCommit:false
  });
});
test("only correct staging Worker health, 401 and exact Pages configuration are public-match",async()=>{
  const r=await probePublicStaging({
    configSource,doFetch:async url=>{
      const target=String(url);
      if(target.startsWith(PUBLIC_STAGING.worker+"/api/health"))
        return json({ok:true,database:true,storage:true,version:"neon-v1.0.0-r42-teacher-staging"});
      if(target.startsWith(PUBLIC_STAGING.worker+"/api/teaching-library/context"))
        return json({error:{code:"unauthenticated"}},401);
      if(target.startsWith(PUBLIC_STAGING.pages+"/config.js"))
        return new Response(configSource,{status:200});
      throw Error("unexpected URL "+target);
    }
  });
  assert.equal(r.status,"PUBLIC_ENDPOINTS_MATCH");
  assert.ok(Object.values(r.checks).every(Boolean));
});
test("public endpoint probe never accepts unhealthy API, anonymous access or altered UI code",async()=>{
  const bad=[
    {code:200,version:"neon-v1.0.0-r42-teacher-staging",status:401,page:configSource+"modified"},
    {code:500,version:"neon-v1.0.0-r42-teacher-staging",status:401,page:configSource},
    {code:200,version:"production-only",status:401,page:configSource},
    {code:200,version:"neon-v1.0.0-r42-teacher-staging",status:200,page:configSource}
  ];
  for(const x of bad){
    const r=await probePublicStaging({
      configSource,doFetch:async url=>{
        if(String(url).includes("/api/health"))
          return json({ok:true,database:true,storage:true,version:x.version},x.code);
        if(String(url).includes("/api/teaching-library/context"))
          return json({},x.status);
        return new Response(x.page,{status:200});
      }
    });
    assert.equal(r.status,"PENDING_STAGING_DEPLOYMENT");
  }
});
