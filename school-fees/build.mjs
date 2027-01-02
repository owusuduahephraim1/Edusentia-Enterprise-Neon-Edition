// Only build an untracked, disposable test copy, never mutate the production tree.
import {mkdtempSync,cpSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const out=mkdtempSync(join(tmpdir(),'school-fees-'));
for(const dir of ['frontend','worker/src'])cpSync(dir,join(out,dir),{recursive:true});
const copy=(file,target)=>cpSync('school-fees/'+file,join(out,target,file));
for(const file of ['checkout.js','checkout.css'])copy(file,'frontend');
for(const file of ['ghana.mjs','momo.mjs','school-fees.ts'])copy(file,'worker/src');
for(const file of ['tsconfig.json','package.json'])cpSync('worker/'+file,join(out,'worker',file));
function patch(file,match,insert){
 const path=join(out,file),s=readFileSync(path,'utf8');
 if(file.startsWith('frontend/')&&s.includes(insert))return;
 if(s.split(match).length!==2)throw Error(file+' integration point changed: '+match);
 writeFileSync(path,s.replace(match,()=>insert));
}
patch('worker/tsconfig.json','"strict":true','"strict":true,"allowJs":true');
patch('worker/src/index.ts',"pathname==='/api/billing/paystack/webhook'","(pathname==='/api/billing/paystack/webhook'||pathname==='/api/school-fees/webhook')");
patch('worker/src/routes.ts','export async function route(', 'import {schoolFees,feeHook} from "./school-fees";\nexport async function route(');
patch('worker/src/routes.ts','  // Public card verification', '  if(method==="POST"&&p==="/api/school-fees/webhook")return feeHook(request,env);\n  // Public card verification');
patch('worker/src/routes.ts','  const billingResponse=', '  if(method==="POST"&&p==="/api/school-fees")return schoolFees(request,env,ctx);\n  const billingResponse=');
patch('frontend/index.html','<link rel="stylesheet" href="enterprise-workspace-sky-theme.css','<link rel="stylesheet" href="checkout.css"><script src="checkout.js"></script>\n<link rel="stylesheet" href="enterprise-workspace-sky-theme.css');
if(!readFileSync(join(out,'frontend/guardian-workspace.js'),'utf8').includes('window.mountSchoolFees?.(host,ordered)'))throw Error('Missing parent checkout dialog');
patch('frontend/accountant-content.js',"function overview(root,data,caps){","function overview(root,data,caps){\n   const slot=document.createElement('div');queueMicrotask(()=>{if(root.isConnected){root.append(slot);void window.mountSchoolFees?.(slot)}});");
patch('frontend/finance-accounts.js','    await renderTab()}','    await renderTab();if(S.role==="system_admin"){const body=byId("financeTabBody");if(body)void window.mountSchoolFees?.(body)}}');
const guardian=readFileSync(join(out,'frontend/guardian-workspace.js'),'utf8');
if(guardian.includes('async function saveCopy(filename,payment){')){
 for(const guard of ['current.reversed!==false','current.refunded!==payment.refunded','current.gross_amount!==payment.gross_amount','EdusentiaProfessionalFinanceReceipts.receiptPdf','()=>saveCopy("Receipt.pdf",p)'])
  if(!guardian.includes(guard))throw Error('Missing receipt check '+guard);
}else{
// Re-authorize the payment at download time in case the dialog has gone stale.
patch('frontend/guardian-workspace.js','async function saveCopy(filename,title,sub,lines){','async function saveCopy(filename,title,sub,lines,payment){');
patch('frontend/guardian-workspace.js','   await download(filename,await familyCopy(title,schoolName,k.full_name,sub,lines),save);',`
   const latest=await H.certified("finance_my_children_fees",{});
   const child=latest?.children?.find(x=>x.id===k.id);
   const current=child?.statement?.payments?.find(x=>x.id===payment.id);
   if(!valid()||!payment.id||!current||current.reversed!==false||current.receipt_no!==payment.receipt_no||
      current.amount!==payment.amount||current.method!==payment.method||current.transaction_date!==payment.transaction_date){
     if(valid())feedback("Receipt unavailable. Refresh your fee statement.");
     return;
   }
   await download(filename,await familyCopy(title,schoolName,child.full_name,child.class_name||sub,lines),save);`);
patch('frontend/guardian-workspace.js','()=>saveCopy("Receipt.pdf","Payment receipt",k.class_name,lines)','()=>saveCopy("Receipt.pdf","Payment receipt",k.class_name,lines,p)');
}
// Wrap only installed schools’ existing access-controlled RPC results.
// Add only a server-supplied tenant parameter. No additional browser RPC.
patch('worker/src/certified-rpc-registry.ts','  const text=spec.setof',`
  let net=false;
  if(["finance_student_statement","finance_my_children_fees","finance_accounts_console"].includes(operation)){
    // The owner may have created only the empty namespace. Any object in it
    // requires net reporting, so a partial install cannot hide refunds.
    // PostgreSQL resolves function names before CASE evaluation. Select the
    // query before parsing it, using this tenant's connection only.
    const [probe]=await tenantTx<any[]>(sql,ctx,txn=>[(txn as any).query("select exists(select from pg_catalog.pg_depend where refclassid='pg_catalog.pg_namespace'::regclass and refobjid=pg_catalog.to_regnamespace('school_momo')) as installed",[])]);
    if(typeof probe[0]?.installed!=="boolean")throw Error("Cannot determine school fee installation");
    net=probe[0].installed;
  }
  if(net)values.push(ctx.tenantId);
  const text=net
    ?"select school_momo.net_report($"+values.length+"::uuid,public."+fn+"("+callArgs+")) as result"
    :spec.setof`);
patch('frontend/guardian-workspace.js','<b>${cash(p.amount)}</b>${p.reversed?', '<b>${cash(p.amount)}</b>${p.refunded?"<small>Refunded "+cash(p.refunded)+"</small>":""}${p.reversed?');
patch('frontend/guardian-workspace.js','["Paid",cash(p.amount)],["Payment date",date(p.transaction_date)]',
 '...(p.refunded?[["Original payment",cash(p.gross_amount)],["Refunded",cash(p.refunded)],["Net paid",cash(p.amount)]]:[["Paid",cash(p.amount)]]),["Payment date",date(p.transaction_date)]');
console.log(out);
