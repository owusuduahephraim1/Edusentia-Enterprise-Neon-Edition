// Only build an untracked, disposable test copy, never mutate the production tree.
import {mkdtempSync,cpSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const out=mkdtempSync(join(tmpdir(),'school-fees-'));
for(const dir of ['frontend','worker/src'])cpSync(dir,join(out,dir),{recursive:true});
const copy=(file,target)=>cpSync('qa/school-fees/'+file,join(out,target,file));
for(const file of ['checkout.js','checkout.css'])copy(file,'frontend');
for(const file of ['gateway.mjs','school-fee-test.ts'])copy(file,'worker/src');
for(const file of ['tsconfig.json','package.json'])cpSync('worker/'+file,join(out,'worker',file));
function patch(file,match,insert){
 const path=join(out,file),s=readFileSync(path,'utf8');
 if(s.split(match).length!==2)throw Error(file+' integration point changed: '+match);
 writeFileSync(path,s.replace(match,()=>insert));
}
patch('worker/tsconfig.json','"strict":true','"strict":true,"allowJs":true');
patch('worker/src/index.ts',"pathname==='/api/billing/paystack/webhook'","(pathname==='/api/billing/paystack/webhook'||pathname==='/api/test-school-fees/webhook')");
patch('worker/src/routes.ts','export async function route(', 'import {feeTest,feeHook} from "./school-fee-test";\nexport async function route(');
patch('worker/src/routes.ts','  // Public card verification', '  if(method==="POST"&&p==="/api/test-school-fees/webhook")return feeHook(request,env);\n  // Public card verification');
patch('worker/src/routes.ts','  const billingResponse=', '  if(method==="POST"&&p==="/api/test-school-fees")return feeTest(request,env,ctx);\n  const billingResponse=');
patch('frontend/index.html','</head>','<link rel="stylesheet" href="checkout.css"><script src="checkout.js"></script></head>');
patch('frontend/guardian-workspace.js','  const root=by(".gw");','  const root=by(".gw");\n  if(id==="family_fees"&&root)void window.mountSchoolFeeTest(root,fees.value?.children);');
patch('frontend/accountant-content.js'," if(tab==='overview'){"," if(tab==='overview'){\n   const slot=document.createElement('div');root.append(slot);void window.mountSchoolFeeTest(slot);");
patch('frontend/finance-accounts.js','    await renderTab()}','    await renderTab();if(S.role==="system_admin"){const body=byId("financeTabBody");if(body)void window.mountSchoolFeeTest(body)}}');
console.log(out);
