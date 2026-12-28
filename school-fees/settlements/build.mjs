import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const out=execFileSync(process.execPath,['school-fees/onboarding/build.mjs'],{encoding:'utf8'}).trim();
const file=n=>join(out,'worker/src',n);
writeFileSync(file('automatic.mjs'),readFileSync('school-fees/settlements/automatic.mjs','utf8').replace("'../momo.mjs'","'./momo.mjs'"));
function insert(src,anchor,value){
 if(src.split(anchor).length!==2)throw Error('Check protected integration: '+anchor);
 return src.replace(anchor,()=>value+anchor);
}
let code=readFileSync(file('school-fees.ts'),'utf8');
code=insert(code,'   const merchant=admin?',`   if(staff&&rows.length){
    const [probe]=await sql\`select to_regclass('school_momo.settlement_checks') is not null as installed\`;
    if(probe?.installed){
     const checks=await sql\`select sc.ref,sc.state,sc.checked_at from school_momo.settlement_checks sc
      join school_momo.orders o on o.ref=sc.ref where o.tenant=\${s.id}::uuid
       and sc.ref in (select jsonb_array_elements_text(\${JSON.stringify(rows.map((r:any)=>r.ref))}::jsonb))\`;
     for(const row of rows)row.settlement=checks.find((c:any)=>c.ref===row.ref);
    }
   }
`);
code+=`
import {sweep} from './automatic.mjs';
export async function scheduledSettlements(env:FeeEnv,when:number){
 const configured=(env as any).FEE_ONBOARDING_SCHOOLS||'';
 const legacy=JSON.parse(env.SCHOOL_MOMO_ROUTES||'[]').map((r:any)=>r.code);
 const codes=[...new Set<string>([...legacy,...configured.split(',')])].filter(c=>/^[A-Z]{3}-[0-9]{6}$/.test(c));
 if(!codes.length)return;
 const code=codes[Math.floor(when/300000)%codes.length];
 const scoped=await routesFor(env,code);
 if(!JSON.parse(scoped.SCHOOL_MOMO_ROUTES||'[]').some((r:any)=>r.code===code&&r.current))return;
 const current=school(scoped,code),sql=tenantDb(scoped,current.db);
 const [probe]=await sql\`select to_regclass('school_momo.settlement_checks') is not null as installed\`;
 if(probe?.installed)await sweep(scoped,sql,current,matchesApproval,provider);
}
`;
writeFileSync(file('school-fees.ts'),code);
let entry=readFileSync(file('index.ts'),'utf8');
entry=insert(entry,'ctx.waitUntil(dispatchScheduledNotifications(env));',`if(controller.cron==='*/5 * * * *'){
     ctx.waitUntil(scheduledSettlements(env,controller.scheduledTime).catch(()=>console.error('School settlement sync unavailable')));
    }
    `);
writeFileSync(file('index.ts'),"import {scheduledSettlements} from './school-fees';\n"+entry);
console.log(out);
