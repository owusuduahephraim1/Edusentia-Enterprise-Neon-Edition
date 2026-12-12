import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {stripTypeScriptTypes} from "node:module";
import {stagingSource,submit,schools} from "../scripts/qa-paired-intake.mjs";
import {ORIGIN,WORKER_URL} from "../scripts/applicant-staging-real-email.mjs";
test("staging overlay restricts both synthetic identities to one controlled inbox",()=>{
 const s=stagingSource(fs.readFileSync("worker/src/applicant-onboarding.ts","utf8"));
 assert.throws(()=>stagingSource(s),/DRIFT/);
 const policy=vm.runInNewContext(stripTypeScriptTypes(s,{mode:"transform"}).replace(/^import .*?;$/gm,"").replace(/^export /gm,"")+"\nqaRecipientAuthorized",{URL});
 const env={APP_ORIGIN:ORIGIN,TURNSTILE_TEST_MODE:"true",APPLICANT_QA_OWNER_INBOX:"info@edusentia.com"};
 for(const [,email] of schools)assert.equal(policy(env,email),true);
 assert.equal(policy(env,"info+outsider@edusentia.com"),false);
 assert.equal(policy({...env,APP_ORIGIN:"https://app.edusentia.com"},schools[0][1]),false);
 assert.ok(s.includes('? "info@edusentia.com" : email]'));
});
test("no retries, redirects, arbitrary schools or unprotected requests",async()=>{
 const key="a".repeat(64),seen=[];
 await assert.rejects(submit(""),/KEY/);
 await submit(key,async(url,o)=>{
  assert.equal(url,WORKER_URL+"/api/public/school-registration");
  assert.equal(o.redirect,"error");
  assert.equal(o.headers["x-edusentia-qa-authorization"],key);
  const {institutionType,contactEmail}=JSON.parse(o.body);
  seen.push([institutionType,contactEmail]);
  return Response.json({registration:{status:"pending",institution_type:institutionType},emailVerificationRequired:true},{status:201});
 });
 assert.deepEqual(seen,schools.map(x=>x.slice(0,2)));
 let n=0;
 await assert.rejects(submit(key,async()=>{n++;return new Response("",{status:409})}),/409/);
 assert.equal(n,1);
});
