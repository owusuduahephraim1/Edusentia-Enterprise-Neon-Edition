import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

test("unauthenticated legacy bootstrap is rate limited until a genuine session resumes",async()=>{
  const code=fs.readFileSync("frontend/api-client.js","utf8");
  const context={
    window:{EDS_MASTER_CONFIG:{apiBaseUrl:"https://api.synthetic.invalid"}},
    Headers,FormData,URLSearchParams,Date,
    sessionStorage:{getItem:()=>"",setItem:()=>{},removeItem:()=>{}},
    fetch:async url=>{
      calls.push(url);
      const path=new URL(url).pathname;
      if(path==="/api/compat/rpc/get_bootstrap_data")
        return {ok:false,status:401,headers:new Headers({"content-type":"application/json"}),json:async()=>({error:{code:"unauthenticated",message:"Sign in first"}})};
      if(path==="/api/session")
        return {ok:true,status:200,headers:new Headers({"content-type":"application/json"}),json:async()=>({authenticated:true})};
      throw new Error("Unexpected test path "+path);
    }
  };
  const calls=[];
  vm.runInNewContext(code,context,{filename:"api-client.js"});
  const api=context.window.EdusentiaApi;
  await assert.rejects(()=>api.certifiedRpc("get_bootstrap_data"),/Sign in first/);
  const first=calls.length;
  for(let i=0;i<60;i++)
    await assert.rejects(()=>api.certifiedRpc("get_bootstrap_data"),/School session required/);
  assert.equal(calls.length,first,"Repeated 401 cannot hammer the Worker");
  assert.equal((await api.session()).authenticated,true);
  assert.equal(calls.length,first+1);
  await assert.rejects(()=>api.certifiedRpc("get_bootstrap_data"),/Sign in first/);
  assert.equal(calls.length,first+2,"Genuine authenticated session clears backoff");
});
test("notification dispatcher fails closed on unconfigured production sender",()=>{
  const s=fs.readFileSync("worker/src/notification-dispatcher.ts","utf8");
  assert.match(s,/if\(!env.RESEND_API_KEY\|\|!env.EMAIL_FROM\)/);
  assert.match(s,/email_provider_not_configured/);
  assert.match(s,/NOTIFICATION_EMAIL_LIVE_APPROVED!=="true"/);
  assert.match(s,/email_delivery_not_approved/);
  assert.match(s,/idempotency-key/);
  const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
  assert.equal(cfg.vars.PAYSTACK_LIVE_APPROVED,"false");
});
