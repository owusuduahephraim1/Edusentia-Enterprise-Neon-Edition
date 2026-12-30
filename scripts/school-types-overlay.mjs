// Apply only academic route additions to the reconstructed serving Worker.
import {readFileSync as read,writeFileSync as write} from 'node:fs';
const load=(name,root='.')=>read(root+'/worker/src/'+name+'.ts','utf8');
function before(src,anchor,body){
  if(src.split(anchor).length!==2)throw Error('Expected one anchor: '+anchor);
  return src.replace(anchor,()=>body+anchor);
}
function extract(src,start,end){
  const i=src.indexOf(start),j=src.indexOf(end,i);
  if(i<0||j<=i)throw Error('QA source mismatch');
  return src.slice(i,j);
}
const routes=load('routes','../qa-source');
const old='  if(method==="GET"&&p==="/api/academics/shs"){';
const paths=extract(routes,'  if(p==="/api/academics/shs/paths"',old);
const scoped=before(paths,'    if(method==="GET"){',[
  '    const [access]=await tenantTx<any[]>(sql,ctx,txn=>[',
  "      txn`select institution_type from app.tenants where id=${ctx.tenantId}::uuid and to_regprocedure('public.shs_plan_console()') is not null`",
  '    ]);',
  '    if(access?.[0]?.institution_type!=="senior_high")return error("forbidden","Senior High workspace unavailable",403,requestId);',
  ''
].join('\n'));
write('worker/src/routes.ts',before(before(load('routes'),'t.institution_type,coalesce(t.settings,',"to_regprocedure('public.shs_plan_console()') is not null as academic_paths_enabled,"),old,scoped));
const qa=load('ghana-standards','../qa-source');
let gh=load('ghana-standards');
const helper=extract(qa,'async function registeredType','async function read(')
 .replace('select institution_type from', "select institution_type, to_regprocedure('public.shs_plan_console()') is not null as enabled from")
 .replace('return rows?.[0]?.institution_type;', 'return rows?.[0]?.enabled===false ? "legacy" : rows?.[0]?.institution_type;');
gh=before(gh,'async function read(',helper);
const cass='    const currentSchool:any=await read(sql,ctx);';
gh=before(gh,cass,extract(qa,'    if(await registeredType',cass).replace('await registeredType(sql,ctx)!=="senior_high"','!["legacy","senior_high"].includes(await registeredType(sql,ctx))'));
const update='    const [updated]=await tenantTx<any[]>';
gh=before(gh,update,extract(qa,'    const type=await registeredType',update).replace('if(!["basic_jhs"', 'if(type!=="legacy"&&(!["basic_jhs"').replace('==="senior_high")))','==="senior_high"))))'));
write('worker/src/ghana-standards.ts',gh);
