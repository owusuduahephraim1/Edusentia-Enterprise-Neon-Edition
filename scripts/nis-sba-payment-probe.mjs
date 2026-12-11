// Benign security-only release probe. No paid order, Paystack API or
// learner record is ever read or written. Compare no-charge POST behavior
// BEFORE and AFTER the code-only Worker promotion. A closed/disabled payment
// handler must remain disabled, never be "fixed" by activating checkout.
import fs from "node:fs";
import {createHmac} from "node:crypto";
const action=process.argv[2];
const root=process.env.RUNNER_TEMP;
if(!["before","after"].includes(action)||!root||
  !/^whsec_[A-Za-z0-9_-]{8,}$/.test(process.env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET||""))
  throw Error("Owner-approved synthetic payment probe lacks reviewed inputs");
const policy=JSON.parse(fs.readFileSync(root+"/nis-sba-payment-state.json","utf8"));
if(!["live","disabled"].includes(policy.mode))
  throw Error("Unknown approved payment mode");
const base="https://api.edusentia.com",limit=AbortSignal.timeout(15000);
const health=await fetch(base+"/api/health",{signal:limit});
let healthBody;
try{healthBody=await health.json();}catch{throw Error("Non-JSON Worker health");}
if(health.status!==200||healthBody?.ok!==true)
  throw Error("Production Worker health not ready before changing traffic");
const method=await fetch(base+"/api/billing/paystack/webhook",
  {method:"GET",signal:AbortSignal.timeout(15000)});
if(method.status!==405)throw Error("Webhook method gate changed");
const body=JSON.stringify({event:"ping",data:{syntheticMarker:"nis-sba-verification-no-charge"}});
const timestamp=Math.floor(Date.now()/1000);
const signature=createHmac("sha512",process.env.PAYSTACK_LIVE_PILOT_WEBHOOK_SECRET)
  .update(String(timestamp)+"."+body).digest("hex");
const response=await fetch(base+"/api/billing/paystack/webhook",{
  method:"POST",headers:{"Content-Type":"application/json",
    "Paystack-Signature":"t="+timestamp+",v1=whk_nipe_safe_probe:"+signature},
  body,signal:AbortSignal.timeout(15000)
});
let result;
try{result=await response.json();}catch{throw Error("Non-JSON synthetic webhook response");}
// The frozen payment code acknowledges harmless signed pings only in live
// mode. Disabled mode must refuse even valid signatures without creating
// a transaction, and this refusal must survive the SBA-only release.
if(policy.mode==="live"){
  if(response.status!==200||result?.ok!==true||result?.ignored!==true)
    throw Error("Existing Live signed no-charge webhook ping is not accepted");
}else if(response.status!==503||result?.error?.code!=="billing_not_configured"){
  throw Error("Disabled Paystack unexpectedly accepted payment webhook");
}
const snapshot={healthStatus:health.status,healthReady:healthBody.ok===true,
  getStatus:method.status,postStatus:response.status,
  pingOk:result?.ok===true,pingIgnored:result?.ignored===true,
  denialCode:result?.error?.code||null};
if(action==="before"){
  fs.writeFileSync(root+"/nis-sba-payment-before.json",JSON.stringify(snapshot),{mode:0o600});
  console.log("Existing production "+policy.state+" webhook/health behavior recorded without initiating payment.");
}else{
  const prior=JSON.parse(fs.readFileSync(root+"/nis-sba-payment-before.json","utf8"));
  if(JSON.stringify(prior)!==JSON.stringify(snapshot))
    throw Error("Serving Paystack webhook/health behavior changed; roll back code-only SBA release");
  const sba=await fetch(base+"/api/sba/standardize",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:'{"action":"preview"}',signal:AbortSignal.timeout(15000)});
  if(sba.status!==401)
    throw Error("Unauthenticated NIS SBA endpoint must deny access with 401");
  console.log("SBA-only Worker release confirmed: exact same production payment behavior, authenticated SBA gate and healthy Worker.");
}
