import test from "node:test";
import assert from "node:assert/strict";
import {smokeAuthenticatedTeacher} from "../scripts/teacher-library-staging-authenticated-smoke.mjs";
const account={email:"teacher.qa@example.test",password:"QA-password-strong-and-synthetic",
  tenantCode:"QA_SCHOOL"};
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{
  status,headers:{"content-type":"application/json",...headers}
});
test("authenticated staging teacher smoke requires synthetic credentials and assigned teacher role",async()=>{
  const paths=[];
  const result=await smokeAuthenticatedTeacher({
    ...account,
    doFetch:async(url,options)=>{
      const path=new URL(url).pathname;paths.push(path);
      if(path==="/api/auth/login"){
        const sent=JSON.parse(options.body);
        assert.equal(sent.turnstileToken,"XXXX.DUMMY.TOKEN.XXXX");
        assert.equal(sent.tenantCode,account.tenantCode);
        assert.equal(options.headers.origin,"https://edusentia-library-staging.pages.dev");
        return json({authenticated:true,
          membership:{role:"class_teacher",tenantCode:account.tenantCode}},
          200,{"set-cookie":"__Host-edusentia_staging_session=test-qa-opaque; HttpOnly; Secure"});
      }
      assert.equal(options.headers.cookie,
        "__Host-edusentia_staging_session=test-qa-opaque");
      if(path==="/api/session")return json({
        authenticated:true,membership:{role:"class_teacher",tenantCode:account.tenantCode}
      });
      if(path==="/api/teaching-library/context")return json({ok:true,result:{
        settings:{enabled:false},assignments:[{class_name:"QA Basic 3",subject_name:"QA Mathematics"}]
      }});
      if(path==="/api/teaching-library/action/configure")
        return json({error:{code:"forbidden"}},403);
      if(path==="/api/auth/logout")return json({ok:true});
      throw Error("Unexpected request");
    }
  });
  assert.equal(result.ok,true);
  assert.equal(result.role,"class_teacher");
  assert.deepEqual(paths,[
    "/api/auth/login","/api/session","/api/teaching-library/context",
    "/api/teaching-library/action/configure","/api/auth/logout"
  ]);
});
test("QA-only smoke never sends non-synthetic credentials or school data",async()=>{
  for(const changes of [
    {email:"real@school.example.com"},
    {tenantCode:"NIS_SCHOOL"},
    {password:"short"},
    {email:"teacher@school.com"},
    {tenantCode:"QA_"}
  ]){
    let calls=0;
    await assert.rejects(()=>smokeAuthenticatedTeacher({...account,...changes,
      doFetch:()=>{calls++;throw Error("network should not be used");}
    }),/synthetic QA/);
    assert.equal(calls,0);
  }
});
test("staging smoke rejects a principal posing as a QA teacher",async()=>{
  const paths=[];
  await assert.rejects(()=>smokeAuthenticatedTeacher({
    ...account,doFetch:async(url)=>{
      paths.push(new URL(url).pathname);
      return json({authenticated:true,membership:{role:"principal",tenantCode:account.tenantCode}},
        200,{"set-cookie":"__Host-edusentia_staging_session=test; HttpOnly"});
    }
  }),/QA user is not an assigned teacher/);
  assert.deepEqual(paths,["/api/auth/login"]);
});
