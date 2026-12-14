import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {parseFirebaseServiceAccount,sendFcmTeacherReminder}
  from "../worker/src/fcm-http-v1.ts";

const source=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
const token="FAKE_DEVICE_TOKEN_FOR_SYNTHETIC_TESTS_1234567890";
async function credential(){
  const pair=await crypto.subtle.generateKey({
    name:"RSASSA-PKCS1-v1_5",modulusLength:2048,
    publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"
  },true,["sign","verify"]);
  const privateKey=await crypto.subtle.exportKey("pkcs8",pair.privateKey);
  const pem="-----BEGIN PRIVATE KEY-----\n"+
    Buffer.from(privateKey).toString("base64").match(/.{1,64}/g).join("\n")+
    "\n-----END PRIVATE KEY-----\n";
  const account={
    project_id:"edusentia-synthetic-fcm",
    client_email:"synthetic-test@edusentia-synthetic-fcm.iam.gserviceaccount.com",
    private_key:pem,
    token_uri:"https://oauth2.googleapis.com/token",
    private_key_id:"synthetic-only-key"
  };
  return {env:{
    SMART_PUSH_DELIVERY_ENABLED:"true",
    SMART_REMINDERS_ENABLED:"true",
    SMART_PUSH_DEVICE_ENROLLMENT_ENABLED:"true",
    SMART_PUSH_PILOT_TENANT_ID:"10000000-0000-4000-8000-000000000001",
    SMART_PUSH_PILOT_TEACHER_USER_ID:"10000000-0000-4000-8000-000000000020",
    FIREBASE_FCM_PROJECT_ID:account.project_id,
    FIREBASE_FCM_SERVICE_ACCOUNT_JSON:JSON.stringify(account)
  },pair};
}
test("sender is wholly inert while any independent activation flag is off",async()=>{
  const {env}=await credential();
  for(const key of ["SMART_PUSH_DELIVERY_ENABLED","SMART_REMINDERS_ENABLED","SMART_PUSH_DEVICE_ENROLLMENT_ENABLED"]){
    const value={...env,[key]:"false"};
    const result=await sendFcmTeacherReminder(value,token,"attendance",{
      fetcher:async()=>{throw Error("network must not be called")}
    });
    assert.equal(result.code,"delivery_disabled");
    assert.equal(result.status,0);
  }
});
test("missing exact pilot teacher or school forbids OAuth and FCM sending even when all three flags are true",async()=>{
  const {env}=await credential();
  for(const override of [
    {SMART_PUSH_PILOT_TENANT_ID:""},
    {SMART_PUSH_PILOT_TEACHER_USER_ID:""},
    {SMART_PUSH_PILOT_TEACHER_USER_ID:"INVALID"},
    {SMART_PUSH_PILOT_TENANT_ID:"00000000-0000-0000-0000-000000000000"}
  ]){
    const value={...env,...override};
    const response=await sendFcmTeacherReminder(value,token,"attendance",{
      fetcher:async()=>{throw Error("Blocked pilot must never make any network request");}
    });
    assert.equal(response.code,"delivery_disabled");
  }
});
test("missing or mismatched Firebase project and arbitrary OAuth endpoint fail closed",async()=>{
  const {env}=await credential();
  assert.throws(()=>parseFirebaseServiceAccount({...env,FIREBASE_FCM_PROJECT_ID:"other-project"}),/mismatch/);
  assert.throws(()=>parseFirebaseServiceAccount({...env,FIREBASE_FCM_PROJECT_ID:""}),/missing/);
  const json=JSON.parse(env.FIREBASE_FCM_SERVICE_ACCOUNT_JSON);
  json.token_uri="https://example.invalid/oauth";
  assert.throws(()=>parseFirebaseServiceAccount({
    ...env,FIREBASE_FCM_SERVICE_ACCOUNT_JSON:JSON.stringify(json)
  }),/mismatch/);
});
test("genuine RS256-signed OAuth assertion requests exact Firebase scope and privacy-safe FCM payload",async()=>{
  const {env,pair}=await credential();
  let calls=0;
  const response=await sendFcmTeacherReminder(env,token,"attendance",{
    time:()=>Date.UTC(2026,11,14,14,59,0),
    fetcher:async(url,init)=>{
      calls++;
      if(calls===1){
        assert.equal(url,"https://oauth2.googleapis.com/token");
        assert.equal(init.method,"POST");
        assert.equal(init.headers["content-type"],"application/x-www-form-urlencoded");
        const form=new URLSearchParams(init.body);
        assert.equal(form.get("grant_type"),"urn:ietf:params:oauth:grant-type:jwt-bearer");
        const segments=form.get("assertion").split(".");
        assert.equal(segments.length,3);
        const getpart=x=>JSON.parse(Buffer.from(x,"base64url").toString("utf8"));
        const header=getpart(segments[0]),claims=getpart(segments[1]);
        assert.equal(header.alg,"RS256");
        assert.equal(claims.aud,"https://oauth2.googleapis.com/token");
        assert.equal(claims.iss,"synthetic-test@edusentia-synthetic-fcm.iam.gserviceaccount.com");
        assert.equal(claims.scope,"https://www.googleapis.com/auth/firebase.messaging");
        assert.equal(claims.exp-claims.iat,3000);
        const authentic=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",
          pair.publicKey,Buffer.from(segments[2],"base64url"),
          new TextEncoder().encode(segments[0]+"."+segments[1]));
        assert.equal(authentic,true);
        return new Response(JSON.stringify({
          access_token:"synthetic_OAuth2_token_with_sufficient_length",
          token_type:"Bearer",expires_in:3600
        }),{status:200});
      }
      assert.equal(calls,2);
      assert.equal(url,"https://fcm.googleapis.com/v1/projects/edusentia-synthetic-fcm/messages:send");
      assert.equal(init.method,"POST");
      assert.equal(init.headers.authorization,"Bearer synthetic_OAuth2_token_with_sufficient_length");
      const body=JSON.parse(init.body);
      assert.deepEqual(body,{message:{
        token,data:{v:"1",category:"attendance"},
        android:{priority:"NORMAL",ttl:"3600s"}
      }});
      assert.equal(JSON.stringify(body).includes("student"),false);
      return new Response(JSON.stringify({name:"projects/edusentia-synthetic-fcm/messages/0:1234%qa"}),{status:200});
    }
  });
  assert.deepEqual(response,{ok:true,permanent:false,code:"accepted",status:200});
  assert.equal(calls,2);
});
test("provider denial is returned only as safe HTTP classification, never raw provider response",async()=>{
  const {env}=await credential();
  let calls=0;
  const response=await sendFcmTeacherReminder(env,token,"sba",{
    fetcher:async()=>{
      calls++;
      return calls===1?new Response(JSON.stringify({
        access_token:"synthetic_OAuth2_token_with_sufficient_length",
        token_type:"Bearer",expires_in:3600
      }),{status:200}):new Response("secret-bad-error-body",{status:403});
    }
  });
  assert.deepEqual(response,{ok:false,permanent:false,code:"fcm_http_403",status:403});
  assert.equal(JSON.stringify(response).includes("secret-bad-error-body"),false);
});
test("FCM must return matching project receipt; successful HTTP status alone does not prove accepted",async()=>{
  const {env}=await credential();
  let calls=0;
  const response=await sendFcmTeacherReminder(env,token,"attendance",{
    fetcher:async()=>{
      calls++;
      return calls===1?
        new Response(JSON.stringify({
          access_token:"synthetic_OAuth2_token_with_sufficient_length",
          token_type:"Bearer",expires_in:3600
        }),{status:200}):
        new Response(JSON.stringify({name:"projects/wrong-project/messages/fake"}),{status:200});
    }
  });
  assert.deepEqual(response,{ok:false,permanent:false,code:"fcm_invalid_receipt",status:200});
  assert.equal(calls,2);
});
test("queue helper is not reachable through an unauthenticated user route",()=>{
  const dispatcher=source("worker/src/smart-push-dispatcher.ts");
  const index=source("worker/src/index.ts");
  const schema=source("database/reference-compat/0112_smart_push_fcm_dispatch.sql");
  const installer=source("database/reference-compat/install-operational-parity.sh");
  assert.match(index,/if\(env.SMART_PUSH_DELIVERY_ENABLED==="true"/);
  assert.match(dispatcher,/schoolAccessForTenantId/);
  assert.match(dispatcher,/smart_push_revalidate/);
  assert.match(dispatcher,/openSealedPushToken/);
  assert.match(schema,/JOIN authn.sessions s/);
  assert.match(schema,/JOIN app.tenant_memberships m/);
  assert.match(schema,/v_items:=public.smart_reminder_preview\(\)/);
  assert.match(schema,/claim_expires_at>now\(\)/);
  assert.match(schema,/tenant_id=d.tenant_id/);
  assert.match(installer,/SMART_PUSH_DELIVERY_SCHEMA_RELEASE_APPROVED:-false/);
  assert.match(installer,/run_once "0112_smart_push_fcm_dispatch"/);
  assert.ok(installer.indexOf('run_once "0111_smart_push_optin_devices"')<
    installer.indexOf('run_once "0112_smart_push_fcm_dispatch"'));
});
