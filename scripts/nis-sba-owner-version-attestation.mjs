// Owner-gated NIS SBA hotfix: read only Cloudflare Worker VERSION metadata
// then make a locally checked upload config mirroring the current live version.
// Never log binding text, credentials or the raw API response.
import fs from "node:fs";
import {createHash} from "node:crypto";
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
const mapOf=bindings=>new Map(bindings.map(b=>[b.name,b]));
const mandatory={
  PAYSTACK_MODE:"live",
  BILLING_CHECKOUT_ENABLED:"true",
  PAYSTACK_LIVE_APPROVED:"true",
  PAYSTACK_WEBHOOK_SIGNING_MODE:"modern",
  PAYSTACK_LIVE_PILOT_SCOPE:"nis-enterprise-term-ghs2-v1"
};
const check=bindings=>{
  const items=mapOf(bindings);
  for(const [name,value] of Object.entries(mandatory)){
    if(items.get(name)?.type!=="plain_text"||items.get(name).text!==value)
      throw Error("The serving Worker payment binding state is no longer the owner-approved live-release baseline: "+name);
  }
  const expiry=items.get("PAYSTACK_LIVE_PILOT_EXPIRES_AT");
  if(expiry?.type!=="plain_text"||!Number.isFinite(Date.parse(expiry.text))||
     Date.parse(expiry.text)>Date.now())
    throw Error("The single-payment checkout must already have expired before SBA release");
  for(const name of ["PAYSTACK_SECRET_KEY","PAYSTACK_WEBHOOK_SECRET","DATABASE_URL","LICENSE_RENEWAL_DATABASE_URL"]){
    if(!["secret_text","secret_key"].includes(items.get(name)?.type))
      throw Error("Existing protected Worker secret binding is missing: "+name);
  }
  if(!bindings.some(x=>x.type==="r2_bucket"&&x.bucket_name==="edusentia-enterprise-neon"))
    throw Error("Production R2 bucket binding changed");
};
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
  const actual=await view(PIN);check(actual.bindings);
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
  console.log("Verified pinned active Paystack Worker, R2 and all binding descriptors. Temporary config mirrors serving version; no binding values logged.");
}else{
  await assertServing();
  const approved=JSON.parse(fs.readFileSync(root+"/nis-sba-baseline-bindings.json","utf8"));
  const newId=fs.readFileSync(root+"/nis-sba-uploaded-version-id.txt","utf8").trim();
  if(newId===PIN)throw Error("SBA candidate cannot be the existing production version");
  const uploaded=await view(newId);
  const desc=descriptors(uploaded.bindings);
  if(JSON.stringify(desc)!==JSON.stringify(approved))
    throw Error("Uploaded SBA candidate changed existing Worker bindings; do not promote");
  console.log("Uploaded SBA candidate bindings match the serving Worker. Production traffic remains unchanged.");
}
