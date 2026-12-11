// Owner-gated NIS SBA hotfix: read only Cloudflare Worker VERSION metadata
// then make a locally checked upload config mirroring the current live version.
// Never log binding text, credentials or the raw API response.
import fs from "node:fs";
import {createHash} from "node:crypto";
import {validateServingPaymentBindings} from "./nis-sba-payment-state-policy.mjs";
const WORKER="edusentia-enterprise-neon-api";
const PIN="928cbcd4-84e3-417d-ba52-7d4e65586712";
const mode=process.argv[2];
const root=process.env.RUNNER_TEMP;
if(!["prepare","verify"].includes(mode)||!root||!process.env.CLOUDFLARE_API_TOKEN||
  !/^[0-9a-f]{32}$/i.test(process.env.CLOUDFLARE_ACCOUNT_ID||""))
  throw Error("Protected release inputs, mode or Cloudflare account are unavailable");
const api=async(path)=>{
  const url="https://api.cloudflare.com/client/v4/accounts/"+
    process.env.CLOUDFLARE_ACCOUNT_ID+path;
  const response=await fetch(url,{method:"GET",redirect:"error",
    headers:{"Authorization":"Bearer "+process.env.CLOUDFLARE_API_TOKEN},
    signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("Cloudflare version metadata GET refused: HTTP "+response.status);
  const obj=await response.json();
  if(obj?.success!==true||!obj.result)throw Error("Cloudflare version metadata unavailable");
  return obj.result;
};
const view=async(id)=>{
  if(!/^[0-9a-f-]{36}$/i.test(id))throw Error("Invalid Worker version id");
  const obj=await api("/workers/workers/"+WORKER+"/versions/"+id);
  if(obj.id!==id||!Array.isArray(obj.bindings))throw Error("Worker version identity/bindings mismatch");
  return obj;
};
const listSecretNames=async()=>{
  // Cloudflare's separate script endpoint verifies secret NAMES and TYPES.
  // Never write or log the API response, even if an unexpected text property
  // is present; only a stripped names/type list may leave this function.
  const result=await api("/workers/scripts/"+WORKER+"/secrets");
  if(!Array.isArray(result))throw Error("Cloudflare names-only secret GET unavailable");
  const present=new Set(),stripped=[];
  for(const secret of result){
    if(typeof secret?.name!=="string"||typeof secret?.type!=="string"||
      present.has(secret.name))throw Error("Cloudflare secret-name API malformed");
    present.add(secret.name);
    stripped.push({name:secret.name,type:secret.type});
  }
  return stripped.sort((a,b)=>a.name.localeCompare(b.name));
};

const digest=v=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const descriptors=bindings=>bindings.map(b=>{
  if(!b?.name||!b?.type)throw Error("Incomplete Worker binding");
  // The GET API omits secret material. Keep only a hash of nonsecret
  // plain-text contents and stable resource IDs for compatibility comparison.
  return {name:b.name,type:b.type,
    checksum:digest(b.type==="plain_text"?b.text??null:
      b.type==="r2_bucket"?b.bucket_name??null:b.type==="secret_text"?"PRESERVED":
      b.type==="secret_key"?"PRESERVED":b.id??b.namespace_id??null)};
}).sort((a,b)=>a.name.localeCompare(b.name));
const assertServing=async()=>{
  const data=JSON.parse(fs.readFileSync(root+"/nis-sba-serving-now.json","utf8"));
  const deployments=Array.isArray(data)?data:Array.isArray(data?.deployments)?data.deployments:[];
  if(!deployments.length||deployments[0]?.versions?.length!==1||
     deployments[0].versions[0].version_id!==PIN||
     Number(deployments[0].versions[0].percentage)!==100)
    throw Error("The actual 100% serving Worker changed; owner release requires new review");
};
if(mode==="prepare"){
  await assertServing();
  const actual=await view(PIN);
  const verifiedSecretNames=await listSecretNames();
  const payment=validateServingPaymentBindings(actual.bindings,Date.now(),verifiedSecretNames);
  fs.writeFileSync(root+"/nis-sba-baseline-secret-names.json",JSON.stringify(verifiedSecretNames),{mode:0o600});
  fs.writeFileSync(root+"/nis-sba-payment-state.json",JSON.stringify(payment),{mode:0o600});
  const baseline=descriptors(actual.bindings);
  fs.writeFileSync(root+"/nis-sba-baseline-bindings.json",JSON.stringify(baseline),{mode:0o600});
  const cfg=JSON.parse(fs.readFileSync("wrangler.jsonc","utf8"));
  if(cfg.name!==WORKER||cfg.r2_buckets?.[0]?.bucket_name!=="edusentia-enterprise-neon"||
     JSON.stringify(cfg.triggers?.crons)!==JSON.stringify(["*/5 * * * *","0 2 * * *"]))
    throw Error("Candidate Worker resource and cron configuration does not match approved source");
  const remoteText=actual.bindings.filter(b=>b.type==="plain_text");
  if(remoteText.length<6)throw Error("Active Worker environment variables unexpectedly missing");
  cfg.vars=Object.fromEntries(remoteText.map(b=>[b.name,b.text]));
  cfg.routes=[{pattern:"api.edusentia.com",zone_name:"edusentia.com",
    custom_domain:true,enabled:true,previews_enabled:false}];
  cfg.workers_dev=true;cfg.preview_urls=true;
  cfg.triggers.crons=["0 2 * * *","*/5 * * * *"];
  fs.writeFileSync("wrangler-nis-sba-owner-upload.jsonc",JSON.stringify(cfg,null,2)+"\n",{mode:0o600});
  console.log("Verified pinned Worker payment state "+payment.state+"; R2 and all binding descriptors preserved. No payment or secret values logged.");
}else{
  await assertServing();
  const approved=JSON.parse(fs.readFileSync(root+"/nis-sba-baseline-bindings.json","utf8"));
  const newId=fs.readFileSync(root+"/nis-sba-uploaded-version-id.txt","utf8").trim();
  if(newId===PIN)throw Error("SBA candidate cannot be the existing production version");
  const uploaded=await view(newId);
  const confirmedSecrets=await listSecretNames();
  const baselineSecrets=JSON.parse(fs.readFileSync(root+"/nis-sba-baseline-secret-names.json","utf8"));
  if(JSON.stringify(confirmedSecrets)!==JSON.stringify(baselineSecrets))
    throw Error("Cloudflare protected secret names/types changed during SBA code-only release");
  const currentState=validateServingPaymentBindings(uploaded.bindings,Date.now(),confirmedSecrets);
  const reviewedState=JSON.parse(fs.readFileSync(root+"/nis-sba-payment-state.json","utf8"));
  if(JSON.stringify(currentState)!==JSON.stringify(reviewedState))
    throw Error("Uploaded Worker changed serving Paystack mode/checkout/signing; release refused");
  const desc=descriptors(uploaded.bindings);
  if(JSON.stringify(desc)!==JSON.stringify(approved))
    throw Error("Uploaded SBA candidate changed existing Worker bindings; do not promote");
  console.log("Uploaded SBA candidate bindings match the serving Worker. Production traffic remains unchanged.");
}
