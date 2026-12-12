import fs from "node:fs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {inspectReleaseBaseline,WORKER,PINNED_SERVING_VERSION as original} from "./applicant-selfservice-owner-preflight.mjs";
import {assertServingDeployment} from "./nis-sba-serving-deployment.mjs";
import {productionNeonDatabaseUrl,assertProductionNeonIdentity} from "./sba-universal-neon-target.mjs";
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
function requireSafe(ok,label){if(!ok)throw Error(label)}
export function scopedApplicant(source,id){
  requireSafe(uuid.test(id),"registration");
  const replace=(a,b)=>{
    requireSafe(source.split(a).length===2,"source drift");
    source=source.replace(a,()=>b);
  };
  // Keep existing registration intake unchanged. Only the pre-approved
  // legacy application may claim an account through real Turnstile.
  const marker='  if(!enabled(env)){';
  replace(marker,'  if(path==="/api/public/school-registration")return null;\n'+marker);
  const guard='    if(!qaRecipientAuthorized(env,email))return json(ACCEPTED,202);';
  replace(guard,guard+'\n    if(reference&&reference!=="'+id+'")return json(ACCEPTED,202);');
  const found="    const found=await sql`select a.registration_id,r.school_name";
  const legacy="      const legacy=await sql`select r.id as registration_id,r.school_name";
  const i=source.indexOf(found),j=source.indexOf(legacy);
  requireSafe(i>0&&j>i,"source drift");
  // Existing account never gets a second email in this pilot. Concurrent
  // requests are serialized by the existing unique INSERT ON CONFLICT.
  source=source.slice(0,i)+'    {\n'+source.slice(j);
  replace("where r.status='pending' and lower(btrim(r.contact_email))=",
    "where r.id='"+id+"'::uuid and r.tenant_id is null and r.status='pending' and lower(btrim(r.contact_email))=");
  return source;
}
export function verifyCandidate(bindings,secrets){
  for(const flag of ["SCHOOL_ACCESS_GATE_ENABLED","SCHOOL_APPLICANT_LOGIN_ENABLED"]){
    const b=bindings.filter(x=>x.name===flag);
    requireSafe(b.length===1&&b[0].type==="plain_text"&&b[0].text==="true","access gate");
  }
  inspectReleaseBaseline(bindings.map(x=>["SCHOOL_ACCESS_GATE_ENABLED","SCHOOL_APPLICANT_LOGIN_ENABLED"].includes(x.name)?{...x,text:"false"}:x),secrets);
}
// Poll a *live* API after the Cloudflare deployment record points to the
// candidate. A successful metadata switch can precede edge propagation.
// Nothing here sends email, changes user state or enables checkout.
export async function verifyControlledPilotPublicApi(request=fetch,{sleep=ms=>new Promise(r=>setTimeout(r,ms)),attempts=8}={}){
  requireSafe(Number.isInteger(attempts)&&attempts>=1&&attempts<=12,"PILOT_POLL_CONFIGURATION_REFUSED");
  let last="PILOT_PUBLIC_API_UNVERIFIED";
  const base="https://api.edusentia.com/api/";
  for(let n=0;n<attempts;n++){
    try{
      const options={method:"GET",redirect:"error",signal:AbortSignal.timeout(12000),
        headers:{"Cache-Control":"no-cache"}};
      const health=await request(base+"health",options);
      if(health.status!==200){
        last="PILOT_HEALTH_HTTP_"+String(health.status);
      }else{
        const payload=await health.json().catch(()=>null);
        if(payload?.ok!==true||payload.database!==true||payload.storage!==true){
          last="PILOT_HEALTH_BODY_UNREADY";
        }else{
          const anonymous=await request(base+"public/applicant/session",options);
          // Fail immediately if the anonymous endpoint grants any session.
          if(anonymous.status===200)throw Error("PILOT_ANONYMOUS_ACCESS_UNSAFE");
          if(anonymous.status===401)return {ok:true,healthy:true,anonymousDenied:true};
          last="PILOT_ANONYMOUS_HTTP_"+String(anonymous.status);
        }
      }
    }catch(e){
      if(String(e?.message)==="PILOT_ANONYMOUS_ACCESS_UNSAFE")throw e;
      last="PILOT_PUBLIC_API_REQUEST_FAILED";
    }
    if(n<attempts-1)await sleep(2500);
  }
  throw Error(last);
}
function safePilotCode(error,phase){
  const raw=String(error?.message||"");
  if(/^PILOT_[A-Z0-9_]{3,80}$/.test(raw))return raw;
  const phases={
    promotion:"PILOT_PROMOTION_COMMAND_OR_TRAFFIC_FAILED",
    health:"PILOT_PUBLIC_HEALTH_UNVERIFIED",
    attestation:"PILOT_FINAL_CANDIDATE_ATTESTATION_FAILED",
    rollback:"PILOT_ROLLBACK_UNVERIFIED"
  };
  return phases[phase]||"PILOT_UNCLASSIFIED_FAILURE";
}
function registration(env){
  const url=productionNeonDatabaseUrl(env.BOOTSTRAP_DATABASE_URL,"edusentia");
  const sql=q=>execFileSync("psql",[url,"-XqAt","-v","ON_ERROR_STOP=1","-c",q],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:20000}).trim();
  assertProductionNeonIdentity(sql("select concat_ws('|',current_setting('neon.branch_id',true),current_setting('neon.compute_mode',true),current_database(),current_user)"),"edusentia");
  const id=sql(`select id from platform.school_registrations
    where lower(school_name)='frihands educational complex' and status='pending' and tenant_id is null
    and contact_email like '%@%.%' and date_trunc('milliseconds',created_at)='2026-12-11T12:59:55.601Z'::timestamptz
    and not exists(select 1 from platform.registration_applicant_accounts)
    and (select count(*) from platform.tenant_control where database_state='isolated_ready')=1
    and exists(select 1 from platform.tenant_control where tenant_code='NIS-000001'
      and status='active' and database_state='isolated_ready' and license_status='active'
      and license_started_at<=now() and license_expires_at>now() and requires_paid_activation=false)
    and exists(select 1 from pg_database where datname='edusentia_tenant_template' and not datallowconn)`);
  requireSafe(uuid.test(id),"registration");return id;
}
async function main(env){
  requireSafe(env.GITHUB_REPOSITORY==="owusuduahephraim1/Edusentia-Enterprise-Neon-Edition"&&
    env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_ACTOR==="owusuduahephraim1"&&
    env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&env.GITHUB_EVENT_NAME==="workflow_dispatch"&&
    env.APPROVAL==="ENABLE_ONE_EXISTING_APPLICANT"&&/^\d+$/.test(env.GITHUB_RUN_ID),"scope");
  const cf=async path=>{
    const r=await fetch("https://api.cloudflare.com/client/v4/accounts/"+env.CLOUDFLARE_ACCOUNT_ID+"/workers/"+path,
      {headers:{Authorization:"Bearer "+env.CLOUDFLARE_API_TOKEN},redirect:"error",signal:AbortSignal.timeout(15000)});
    requireSafe(r.ok,"provider");const data=await r.json();requireSafe(data.success&&data.result,"metadata");return data.result;
  };
  const serving=async id=>assertServingDeployment(await cf("scripts/"+WORKER+"/deployments"),id);
  const attest=async(id,validate)=>{
    const v=await cf("workers/"+WORKER+"/versions/"+id);
    requireSafe(v.id===id,"identity");
    validate(v.bindings,await cf("scripts/"+WORKER+"/secrets"));
  };
  const wr=(...args)=>execFileSync("npx",["--yes","wrangler@4.151.3",...args],{
    cwd:"worker",stdio:["ignore","pipe","pipe"],encoding:"utf8",timeout:120000});
  const traffic=(id,message)=>wr("versions","deploy",id+"@100%","--name",WORKER,"--yes","--message",message);
  const wait=async id=>{
    for(let n=0;n<12;n++){try{await serving(id);return}catch{await new Promise(r=>setTimeout(r,2500))}}
    throw Error("traffic");
  };
  let phase="baseline";
  try{
    await serving(original);await attest(original,inspectReleaseBaseline);
    const id=registration(env);
    phase="build";
    const path="worker/src/applicant-onboarding.ts";
    fs.writeFileSync(path,scopedApplicant(fs.readFileSync(path,"utf8"),id));
    const cfg=JSON.parse(fs.readFileSync("worker/wrangler.jsonc","utf8"));
    requireSafe(cfg.name===WORKER&&cfg.vars.PAYSTACK_MODE==="disabled"&&cfg.vars.BILLING_CHECKOUT_ENABLED==="false","config");
    Object.assign(cfg.vars,{SCHOOL_APPLICANT_LOGIN_ENABLED:"true",SCHOOL_ACCESS_GATE_ENABLED:"true"});
    fs.writeFileSync("worker/pilot.jsonc",JSON.stringify(cfg));
    execFileSync("npm",["run","check:worker"],{stdio:"pipe",timeout:90000});
    const tag="applicant-"+env.GITHUB_RUN_ID+"-"+env.GITHUB_RUN_ATTEMPT;
    phase="inactive upload";
    wr("versions","upload","--config","pilot.jsonc","--env=","--strict","--keep-vars","--experimental-provision=false","--experimental-auto-create=false","--tag",tag,"--message","One existing applicant, checkout disabled");
    await serving(original);
    phase="inactive candidate";
    const list=JSON.parse(wr("versions","list","--json"));
    const matches=(Array.isArray(list)?list:list.versions).filter(v=>Object.values(v.annotations||{}).includes(tag));
    requireSafe(matches.length===1&&uuid.test(matches[0].id)&&matches[0].id!==original,"tag");
    const candidate=matches[0].id;
    await attest(candidate,verifyCandidate);requireSafe(registration(env)===id,"moved");await serving(original);
    phase="promotion";
    try{
      traffic(candidate,"Controlled applicant access, payments off");await wait(candidate);
      phase="health";
      await verifyControlledPilotPublicApi();
      phase="attestation";
      await attest(candidate,verifyCandidate);await serving(candidate);
      console.log("Verified 100% controlled applicant Worker",candidate,
        "checkout off. No email sent by workflow.");
    }catch(e){
      // Preserve a safe, enumerated failure reason. The previous script
      // discarded the cause and every failed run only reported "rolled back".
      const reason=safePilotCode(e,phase);
      console.error("Controlled applicant pilot verification:",reason);
      phase="rollback";
      try{
        traffic(original,"Restore verified pre-pilot Worker");
        await wait(original);
        await attest(original,inspectReleaseBaseline);
        phase="rolled back";
        console.error("PILOT_ROLLBACK_VERIFIED_PINNED_BASELINE");
      }catch(rollbackError){
        console.error("PILOT_ROLLBACK_UNVERIFIED");
        throw Error("PILOT_ROLLBACK_UNVERIFIED");
      }
      throw Error(reason);
    }
  }catch{console.error("Pilot stopped at",phase);process.exitCode=1}
}
if(process.argv[1]===fileURLToPath(import.meta.url))main(process.env).catch(()=>{console.error("Pilot scope refused");process.exitCode=1});
