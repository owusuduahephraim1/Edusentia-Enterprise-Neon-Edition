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
  if(typeof value!=="string")problem("Enter a login domain or leave it blank.");
  const domain=value.trim().toLowerCase();
  if(!domain)return null;
  if(domain.length>180||!/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)
    ||/(^|\.)(edusentia\.com|example|invalid|test|localhost|local|internal)$/.test(domain)
    ||/^[a-z]+\d+\.app$/.test(domain))problem("Enter an available login domain such as school.edu.gh, without a URL or email address.");
  return domain;
}
type SchoolContext=SessionContext & {priorDomain?:()=>Promise<string>};

async function record(master:Sql,ctx:SchoolContext){
  const [current]=await master`select fallback,configured from platform.school_login_domains
    where tenant_id=${ctx.tenantId}::uuid`;
  if(current)return current;
  // Keep an existing custom preference when available. The old school-code
  // default is reserved and maps to the automatic school-name namespace.
  const previous=await ctx.priorDomain?.();
  let initial:string|null=null;
  if(previous){
    try{initial=customDomain(previous);}catch{ /* Invalid legacy setting. */ }
  }
  for(let i=1;i<=1000;i++){
    const fallback=fallbackDomain(ctx.tenantName,i);
    const [created]=await master`insert into platform.school_login_domains(tenant_id,fallback,changed_by,configured)
      select ${ctx.tenantId}::uuid,${fallback},${ctx.userId}::uuid,${initial}::text
      where not exists(select 1 from platform.login_directory where split_part(email_normalized,'@',2)=${fallback})
      and (${initial}::text is null or (
        not exists(select 1 from platform.login_directory where tenant_id<>${ctx.tenantId}::uuid and split_part(email_normalized,'@',2)=${initial})
        and not exists(select 1 from platform.school_logins where tenant_id<>${ctx.tenantId}::uuid and split_part(login,'@',2)=${initial})))
      on conflict do nothing returning fallback,configured`;
    if(created)return created;
    const [winner]=await master`select fallback,configured from platform.school_login_domains where tenant_id=${ctx.tenantId}::uuid`;
    if(winner)return winner;
    if(initial){
      const [taken]=await master`select 1 where exists(select 1 from platform.school_login_domains where configured=${initial})
        or exists(select 1 from platform.login_directory where tenant_id<>${ctx.tenantId}::uuid and split_part(email_normalized,'@',2)=${initial})
        or exists(select 1 from platform.school_logins where tenant_id<>${ctx.tenantId}::uuid and split_part(login,'@',2)=${initial})`;
      if(taken){initial=null;i--;}
    }
  }
  problem("School domain unavailable. Contact support.");
}

export async function schoolDomain(master:Sql,ctx:SchoolContext,action="login_domain",value?:unknown){
  let row=await record(master,ctx);
  if(action==="save_login_domain"){
    const domain=customDomain(value);
    try{
      const [saved]=await master`update platform.school_login_domains
        set configured=${domain},changed_by=${ctx.userId}::uuid,changed_at=now()
        where tenant_id=${ctx.tenantId}::uuid and (${domain}::text is null or (
          not exists(select 1 from platform.login_directory
            where tenant_id<>${ctx.tenantId}::uuid and split_part(email_normalized,'@',2)=${domain})
          and not exists(select 1 from platform.school_logins
            where tenant_id<>${ctx.tenantId}::uuid and split_part(login,'@',2)=${domain})))
        returning fallback,configured`;
      if(!saved)problem("This login domain is unavailable. Choose another or leave it blank.");
      row=saved;
    }catch(e:any){
      if(e.code==="23505")problem("This login domain is unavailable. Choose another or leave it blank.");
      throw e;
    }
  }
  return {domain:String(row.configured||row.fallback),configured:String(row.configured||""),fallback:String(row.fallback)};
}

// A preview never reserves a name. Creation atomically claims it on the master.
export async function allocate(master:Sql,ctx:SchoolContext,name:string,userId?:string,original?:string){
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
        and coalesce(configured,fallback)=${domain} for share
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

// A generated login is not a contact address. Never infer delivery consent
// from a sign-in domain, even when it resembles a real mailbox.
export async function internalRecipients(master:Sql,tenantId:string,addresses:string[]){
  const candidates=[...new Set(addresses.map(x=>x.trim().toLowerCase()).filter(Boolean))];
  if(!candidates.length)return new Set<string>();
  const rows=await master`select login,original from platform.school_logins
    where tenant_id=${tenantId}::uuid and (
      login in (select jsonb_array_elements_text(${JSON.stringify(candidates)}::jsonb))
      or original in (select jsonb_array_elements_text(${JSON.stringify(candidates)}::jsonb)))`;
  return new Set<string>(rows.flatMap(row=>[String(row.login),String(row.original||"")]).filter(Boolean));
}
