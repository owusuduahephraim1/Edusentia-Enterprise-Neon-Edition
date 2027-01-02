// Layer on the checkout candidate only. Do not overwrite the live release builder.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {join} from 'node:path';
const out=execFileSync(process.execPath,['school-fees/build.mjs'],{encoding:'utf8'}).trim();
function edit(path,from,to){
 const file=join(out,path),source=readFileSync(file,'utf8');
 if(path.startsWith('frontend/')&&source.includes(to))return;
 if(source.split(from).length!==2)throw Error('Check integration anchor in '+path);
 writeFileSync(file,source.replace(from,()=>to));
}
for(const path of ['worker/src/beneficiary.mjs','frontend/settlement-setup.js'])
 copyFileSync('school-fees/onboarding/'+path.split('/').pop(),join(out,path));
for(const [path,anchor,platform] of [
 ['worker/src/routes.ts','  if(method==="POST"&&p==="/api/school-fees")',false],
 ['worker/src/platform-routes.ts','  // AAL2 Platform Super Administrator only.',true]
]){
 if(!platform)edit(path,anchor,'  if(method==="POST"&&p==="/api/payments/verify-momo")return verifyMomo(request,env,ctx);\n'+anchor);
 edit(path,anchor,'  if(method==="POST"&&p==="/api/'+(platform?'platform/':'')+'fee-destinations")return onboarding(request,env,ctx,'+platform+');\n'+anchor);
 edit(path,'import type {','import {onboarding,verifyMomo} from "./beneficiary.mjs";\nimport type {');
}
const worker=join(out,'worker/src/school-fees.ts');
let src=readFileSync(worker,'utf8');
if(src.split('const current=school(env,codeOf(ref));').length!==3||!src.includes('const s=school(env,ctx.tenantCode);'))throw Error('Routing changed');
src=src.replaceAll('const current=school(env,codeOf(ref));','env=await routesFor(env,codeOf(ref));\n const current=school(env,codeOf(ref));')
 .replace('const s=school(env,ctx.tenantCode);','env=await routesFor(env,ctx.tenantCode);\n  const s=school(env,ctx.tenantCode);');
// Avoid expanding a tenant's route list twice on the nested check/reconcile calls.
src=src.replace('env=await routesFor(env,ctx.tenantCode);','const original=env;env=await routesFor(env,ctx.tenantCode);')
 .replace('await inspectRecord(env,body.ref','await inspectRecord(original,body.ref')
 .replace('await reconcile(env,body.ref','await reconcile(original,body.ref');
writeFileSync(worker,'import {routesFor} from "./beneficiary.mjs";\n'+src);
for(const file of ['frontend/index.html','frontend/platform-saas-admin.html'])
 edit(file,'</head>','<script src="settlement-setup.js?v=1"></script></head>');
edit('frontend/service-worker.js','const SHELL = [','const SHELL = ["./settlement-setup.js?v=1",');
edit('frontend/app.js','      await window.mountSchoolFees(slot);',`      const setup=document.createElement("div");
      slot.append(setup);
      const available=await window.schoolSettlementSetup?.(setup);
      if(!current())return;
      await window.mountSchoolFees(slot);
      if(current()&&available){host.replaceChildren(slot);return;}`);
edit('frontend/accountant-content.js',"   const slot=document.createElement('div');queueMicrotask(()=>{if(root.isConnected){root.append(slot);void window.mountSchoolFees?.(slot)}});","   const slot=document.createElement('div');queueMicrotask(()=>{if(root.isConnected){root.append(slot);void window.mountSchoolFees?.(slot)}});\n   queueMicrotask(()=>{if(slot.isConnected){const setup=document.createElement('div');slot.prepend(setup);void window.schoolSettlementSetup?.(setup)}});");
edit('frontend/platform-workspace.js','ready(t)?action("Delete school","delete-tenant",t.tenant_id,"danger"):"")}</div>`);',`ready(t)?action("Delete school","delete-tenant",t.tenant_id,"danger"):"")}
      <div id="schoolSettlementReview"></div></div>\`);
    const slot=document.getElementById("schoolSettlementReview");
    if(slot&&ready(t))void window.schoolSettlementSetup?.(slot,t.tenant_id);`);
console.log(out);
