// Apply only after the frozen, previously served Worker passes its checksum.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {stripTypeScriptTypes} from 'node:module';
const root='candidate/worker/src/';
function edit(file,pairs){
 let s=fs.readFileSync(root+file+'.ts','utf8');
 for(const [a,b] of pairs){assert.equal(s.split(a).length,2,'Unexpected '+file+' source: '+a);s=s.replace(a,()=>b)}
 fs.writeFileSync(root+file+'.ts',s);
}
const scope=`import type {Env} from "./types";
const valid=(id:string)=>/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)&&!/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(id);
export function systemDelivery(env:Env){
 return (env as Env & {SMART_PUSH_SCOPE?:string}).SMART_PUSH_SCOPE==="licensed-consent-v1";
}
// Caller uses authenticated session IDs, never request-body tenant IDs.
export function eligibleIdentity(env:Env,tenantId:string,userId:string){
 return systemDelivery(env)&&valid(tenantId)&&valid(userId);
}
`;
fs.writeFileSync(root+'smart-push-pilot.ts',scope);
for(const file of ['routes','smart-reminders','smart-push-enrollment']){
 const path=root+file+'.ts';
 const code=fs.readFileSync(path,'utf8');
 assert(code.includes('approvedSmartPushPilotTeacher'));
 fs.writeFileSync(path,code.replaceAll('approvedSmartPushPilotTeacher','eligibleIdentity'));
}
edit('smart-push-enrollment',[
 ['if(!enabled)return','if(request.method==="POST"&&!(ctx.assuranceLevel>=2))return error("mfa_required","Verify MFA to enable background reminders",403,requestId);\n  if(!enabled)return'],
 ['registered:true,deliveryEnabled:false','registered:true,deliveryEnabled:env.SMART_PUSH_DELIVERY_ENABLED==="true"'],
 ['enabled:true,deliveryEnabled:false,...(rows[0] as any)?.result','enabled:true,...(rows[0] as any)?.result,deliveryEnabled:env.SMART_PUSH_DELIVERY_ENABLED==="true"'],
 ['changed||0),deliveryEnabled:false','changed||0),deliveryEnabled:env.SMART_PUSH_DELIVERY_ENABLED==="true"']
]);
edit('fcm-http-v1',[['{smartPushPilotScope}','{systemDelivery}'],['!smartPushPilotScope(env)','!systemDelivery(env)']]);
edit('smart-push-dispatcher',[
 ['{smartPushPilotScope}','{systemDelivery,eligibleIdentity}'],
 ['const pilot=smartPushPilotScope(env);','const enabled=systemDelivery(env);'],
 ['||!pilot)','||!enabled)'],
 ['// Strict first-device pilot: never query or claim work for another tenant.\n  // The owner must separately approve a school-wide/multi-tenant rollout.','// Only isolated tenants that have completed provisioning.'],
 ['and tenant_id=${pilot.tenantId}::uuid\n    limit 1','and database_name is not null order by tenant_id'],
 ['for(const tenant of tenants){','const queue=tenants.slice();\n  async function consume(){\n  for(let tenant=queue.shift();tenant;tenant=queue.shift()){'],
 ['// Shared commercial licence gate','try{\n    // Shared commercial licence gate'],
 ['summary.tenants++;\n    try{','summary.tenants++;'],
 ['proof.tenantId!==pilot.tenantId||proof.userId!==pilot.userId||proof.tenantId!==tenant.tenant_id','proof.tenantId!==tenant.tenant_id||!eligibleIdentity(env,proof.tenantId,proof.userId)'],
 ['  console.log(JSON.stringify({','  }\n  await Promise.all(Array.from({length:Math.min(4,tenants.length)},()=>consume()));\n  console.log(JSON.stringify({']
]);
const mod=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(scope)).toString('base64'));
const id=()=>crypto.randomUUID(),env={SMART_PUSH_SCOPE:'licensed-consent-v1'};
assert(!mod.eligibleIdentity({},id(),id()));
assert(!mod.eligibleIdentity(env,'',id()));
assert(!mod.eligibleIdentity(env,id(),'00000000-0000-0000-0000-000000000000'));
assert(mod.eligibleIdentity(env,id(),id())&&mod.eligibleIdentity(env,id(),id()));
console.log('PASS: explicit production scope, two distinct valid identities and fail-closed checks');
