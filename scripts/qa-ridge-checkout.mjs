import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {assertHotfixScope,prepare,deployStagingVersion,pollExactStagingVersion} from "./applicant-staging-login-hotfix.mjs";
import {verifyBindings,normalizeQaVersionBindings,WORKER_NAME,WORKER_URL,readQaSql} from "./applicant-staging-real-email.mjs";
import {currentDeploymentSnapshot} from "./audit-resend-undeployed-worker-version.mjs";
import {audit} from "./qa-restricted-credential-readonly-audit.mjs";
import {probeQaStagingWebhook} from "./paystack-qa-staging-webhook-smoke.mjs";
import {stagingSource} from "./qa-paired-intake.mjs";
const tenant="ce160834-f172-4a10-8b59-dd3c4a53dfc7";
const cfg="worker/.wrangler.applicant-login-hotfix.jsonc";
function check(ok,code){if(!ok)throw Error("RIDGE_"+code);}
export function scopedSource(src){
 const change=(from,to)=>{
  check(src.split(from).length===2,"SOURCE_DRIFT");
  src=src.replace(from,to);
 };
 change('const checkoutReady=isReady(env)&&approvedPublicPrices&&allowedSchool&&(', 'const checkoutReady=ctx.tenantId==="'+tenant+'"&&isReady(env)&&approvedPublicPrices&&allowedSchool&&(');
 change('const pilot=env.PAYSTACK_MODE==="live"&&!commercial;',
  'if(String(env.PAYSTACK_MODE)!=="test"||ctx.tenantId!=="'+tenant+'"||String(planCode)!=="starter"||periodType!=="academic_term")return error("qa_scope","Ridge TEST only",403,requestId);\n    const pilot=env.PAYSTACK_MODE==="live"&&!commercial;');
 change(':submittedKey;',':"00000000-0000-4000-8000-000000000004";');
 change('const contact=emailFor(ctx,env);','if(amount!==100||currency!=="GHS")return error("qa_price","TEST price changed",409,requestId);\n    const contact=emailFor(ctx,env);');
 change('if(env.PAYSTACK_MODE==="live"&&verification?.domain!=="live")','if(env.PAYSTACK_MODE!=="test"||verification?.domain!=="test")');
 change('if(!matched||(env.PAYSTACK_MODE==="live"&&payment?.domain!=="live"))','if(!matched||env.PAYSTACK_MODE!=="test"||payment?.domain!=="test")');
 return src;
}
export function settings(key,expiry){
 check(/^sk_test_[a-zA-Z0-9_-]{8,}$/.test(key||""),"TEST_KEY");
 check(Date.parse(expiry)>Date.now()&&Date.parse(expiry)<=Date.now()+3600000,"WINDOW");
 return {PAYSTACK_MODE:"test",BILLING_CHECKOUT_ENABLED:"true",PAYSTACK_LIVE_APPROVED:"false",
   PAYSTACK_WEBHOOK_SIGNING_MODE:"legacy",PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT:expiry};
}
async function attest(env,flags){
 const get=async path=>{
  const r=await fetch("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+
    "/workers/scripts/"+WORKER_NAME+path,{headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN},
      redirect:"error",signal:AbortSignal.timeout(15000)});
  check(r.ok,"METADATA");
  const data=await r.json();check(data.success,"PROVIDER");return data;
 };
 const snap=async()=>currentDeploymentSnapshot(await get("/deployments"));
 const before=await snap();
 check(before.versions.length===1&&before.versions[0].percentage===100,"TRAFFIC");
 const id=before.versions[0].version_id;
 const v=(await get("/versions/"+encodeURIComponent(id))).result;
 check(v.id===id,"VERSION");
 const list=normalizeQaVersionBindings(v.resources.bindings);
 const map=new Map(list.map(x=>[x.name,x]));
 for(const k of ["PROVISIONER_DATABASE_URL","LICENSE_RENEWAL_DATABASE_URL",...(flags?["PAYSTACK_SECRET_KEY"]:[])])
   check(map.get(k)?.type==="secret_text","BINDINGS");
 if(flags){
   for(const [k,val] of Object.entries(flags))check(map.get(k)?.type==="plain_text"&&map.get(k).text===val,"FLAG");
 }
 verifyBindings(list,flags);
 check(JSON.stringify(before)===JSON.stringify(await snap()),"MOVED");
 return {versionId:id,mode:"enabled",oneServingVersion:true,stagingOnly:true,qaSecretAndSenderPresent:true};
}
async function deploy(env,open){
 prepare(env);
 const file=env.RUNNER_TEMP+"/applicant-login-hotfix-secrets.json";
 const key=env.PAYSTACK_QA_TEST_SECRET_KEY;
 const flags=open?settings(key,new Date(Date.now()+45*60000).toISOString()):null;
 if(open){
  const config=JSON.parse(fs.readFileSync(cfg));
  Object.assign(config.env.staging.vars,flags);
  fs.writeFileSync(cfg,JSON.stringify(config));
  fs.writeFileSync(file,JSON.stringify({...JSON.parse(fs.readFileSync(file)),PAYSTACK_SECRET_KEY:key}));
 }
 const id=deployStagingVersion(env);
 await pollExactStagingVersion(env,id,"enabled",{attest:async()=>{
   try{return await attest(env,flags);}catch{throw Error("QA_LOGIN_DEPLOYMENT_MOVED_DURING_AUDIT");}
 }});
 const health=await fetch(WORKER_URL+"/api/health",{redirect:"error",signal:AbortSignal.timeout(10000)});
 const h=await health.json();check(health.ok&&h.database===true&&h.storage===true,"HEALTH");
 if(open){
  const result=await probeQaStagingWebhook({key});
  check(result.ok,"WEBHOOK");
  console.log("Ridge TEST gateway checks",result.checks,"checkout closes",flags.PAYSTACK_QA_TEST_CHECKOUT_EXPIRES_AT);
 }else console.log("Staging checkout disabled and health verified");
}
async function main(env){
 assertHotfixScope(env);
 check(["OPEN_RIDGE_TEST","CLOSE_RIDGE_TEST"].includes(env.RIDGE_ACTION),"ACTION");
 const open=env.RIDGE_ACTION==="OPEN_RIDGE_TEST";
 if(open){
  settings(env.PAYSTACK_QA_TEST_SECRET_KEY,new Date(Date.now()+600000).toISOString());
  await audit({env});
  check(readQaSql("select current_setting('neon.branch_id')",env)==="br-cool-sun-be6i7z3v","BRANCH");
 }
 for(const [name,transform] of [["applicant-onboarding",stagingSource],["subscription-billing",scopedSource]]){
  const path="worker/src/"+name+".ts";
  fs.writeFileSync(path,transform(fs.readFileSync(path,"utf8")));
 }
 try{await deploy(env,open);}
 catch(e){if(open)await deploy(env,false);throw e;}
}
if(process.argv[1]===fileURLToPath(import.meta.url))main(process.env).catch(e=>{
 console.error(/^(RIDGE|QA)_[A-Z0-9_]+$/.test(e.message)?e.message:"RIDGE_OPERATION_FAILED");
 process.exitCode=1;
});
