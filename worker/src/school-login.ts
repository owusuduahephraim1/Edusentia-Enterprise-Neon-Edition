import type { SessionContext } from "./types";
import type { Sql } from "./db";

const reserved=new Set("app www api verify admin mail support help demo docs cdn updates login accounts auth status static download downloads billing dev staging dashboard portal schools".split(" "));
const titles=new Set("mr mrs ms miss madam master dr doctor rev reverend prof professor principal headmaster headmistress".split(" "));
function parts(value:string){
  return value.normalize("NFKD").toLowerCase().split(/\s+/).map(x=>x.replace(/[^a-z0-9]/g,"")).filter(Boolean);
}
function problem(message:string):never{
  throw Object.assign(new Error(message),{status:409,code:"school_login_conflict"});
}
export function fallbackDomain(name:string,index:number){
  let base=parts(name).join("")||"school";
  if(reserved.has(base))base+="school";
  const suffix=index===1?"":String(index);
  return base.slice(0,63-suffix.length)+suffix+".edusentia.com";
}
export function localName(name:string,index:number){
  const words=parts(name);
  while(words.length>1&&titles.has(words[0]))words.shift();
  const first=words[0]||"user";
  if(index===1)return first.slice(0,64);
  const last=words.length>1?words[words.length-1]:"";
  const suffix=last&&index===2?"":String(last?index-1:index);
  return (last?first.slice(0,31)+"."+last:first).slice(0,64-suffix.length)+suffix;
}
export function customDomain(value:unknown){
  const domain=String(value??"").trim().toLowerCase();
  if(domain.length>180||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    ||/(^|\.)(edusentia\.com|example|invalid|test|localhost|local|internal)$/.test(domain)
    ||/^[a-z]+\d+\.app$/.test(domain))problem("Enter a school-owned public domain without a URL or email address.");
  return domain;
}
export function hasProof(data:any,owner:string,proof:string){
  return data?.Status===0&&Array.isArray(data.Answer)&&data.Answer.some((r:any)=>
    r.type===16&&String(r.name).toLowerCase().replace(/\.$/,"")===owner&&r.data===JSON.stringify(proof));
}
async function record(master:Sql,ctx:SessionContext){
  for(let i=1;i<=1000;i++){
    const fallback=fallbackDomain(ctx.tenantName,i);
    const [row]=await master`select *,coalesce(verified_until>now(),false) valid,
      coalesce(expires_at>now(),false) pending_valid from platform.school_login_domains
      where tenant_id=${ctx.tenantId}::uuid`;
    if(row)return row;
    const [created]=await master`insert into platform.school_login_domains(tenant_id,fallback,changed_by)
      select ${ctx.tenantId}::uuid,${fallback},${ctx.userId}::uuid
      where not exists(select 1 from platform.login_directory where split_part(email_normalized,'@',2)=${fallback})
      on conflict do nothing returning *`;
    if(created)return created;
  }
  problem("School domain unavailable. Contact support.");
}
export async function schoolDomain(master:Sql,ctx:SessionContext,action="login_domain",value?:unknown){
  const row=await record(master,ctx);
  if(action==="request_domain"){
    const domain=customDomain(value);
    await master`update platform.school_login_domains set pending=${domain},challenge=${crypto.randomUUID()}::uuid,
      expires_at=now()+interval '24 hours',changed_by=${ctx.userId}::uuid,changed_at=now()
      where tenant_id=${ctx.tenantId}::uuid`;
    return schoolDomain(master,ctx);
  }
  if(action==="verify_domain"){
    if(!row.pending_valid||!row.challenge)problem("Request a fresh TXT record first.");
    const domain=customDomain(row.pending),owner="_edusentia."+domain;
    const response=await fetch("https://cloudflare-dns.com/dns-query?type=TXT&name="+encodeURIComponent(owner),
      {headers:{Accept:"application/dns-json"},redirect:"error",signal:AbortSignal.timeout(6000)});
    if(!response.ok||!hasProof(await response.json(),owner,"edusentia="+row.challenge))
      problem("TXT record not found. Check the value and allow time for DNS propagation.");
    try{
      const rows=await master`update platform.school_login_domains set verified=pending,verified_until=now()+interval '90 days',
        pending=null,challenge=null,expires_at=null,changed_by=${ctx.userId}::uuid,changed_at=now()
        where tenant_id=${ctx.tenantId}::uuid and challenge=${row.challenge}::uuid and expires_at>now()
        and pending=${domain} and not exists(select 1 from platform.login_directory
          where tenant_id<>${ctx.tenantId}::uuid and split_part(email_normalized,'@',2)=${domain})
        and not exists(select 1 from platform.school_logins
          where tenant_id<>${ctx.tenantId}::uuid and split_part(login,'@',2)=${domain})
        returning verified`;
      if(!rows.length)problem("Domain unavailable or challenge changed.");
    }catch(e:any){if(e.code==="23505")problem("Domain unavailable.");throw e;}
    return schoolDomain(master,ctx);
  }
  return {domain:String(row.valid?row.verified:row.fallback),verifiedUntil:row.verified_until,
    host:row.pending_valid?"_edusentia."+row.pending:"",txt:row.pending_valid?"edusentia="+row.challenge:""};
}

// A preview never reserves a name. Creation atomically claims it on the master.
export async function allocate(master:Sql,ctx:SessionContext,name:string,userId?:string,original?:string){
  const {domain}=await schoolDomain(master,ctx);
  for(let start=1,conflicts=0;start<=10000&&conflicts<5;){
    const candidates=Array.from({length:100},(_,i)=>localName(name,start+i)+"@"+domain);
    const [free]=await master`select candidate from jsonb_array_elements_text(${JSON.stringify(candidates)}::jsonb)
      with ordinality as proposed(candidate,position_no)
      where not exists(select 1 from platform.login_directory where email_normalized=candidate)
      and not exists(select 1 from platform.school_logins where login=candidate)
      and not exists(select 1 from platform.lookup_admin_login(candidate))
      order by position_no limit 1`;
    if(!free){start+=100;continue;}
    const email=String(free.candidate);
    if(!userId)return email;
    const rows=await master`insert into platform.school_logins(login,tenant_id,user_id,original,created_by)
      select ${email},${ctx.tenantId}::uuid,${userId}::uuid,${original||null},${ctx.userId}::uuid
      from platform.school_login_domains where tenant_id=${ctx.tenantId}::uuid
        and (case when verified_until>now() then verified else fallback end)=${domain}
      on conflict do nothing returning login`;
    if(rows.length)return email;
    const [existing]=await master`select login,original from platform.school_logins
      where tenant_id=${ctx.tenantId}::uuid and user_id=${userId}::uuid`;
    if(original&&existing?.original===original)return String(existing.login);
    if(existing)problem("Login already allocated.");
    conflicts++;
  }
  problem("No login available for this name.");
}
