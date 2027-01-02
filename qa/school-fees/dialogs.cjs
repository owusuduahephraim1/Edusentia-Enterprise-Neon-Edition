const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
const browser=await chromium.launch();
process.chdir("../../frontend");
for(const width of [320,390,768,1024,1440]){
const p=await browser.newPage({viewport:{width,height:740}});
p.setDefaultTimeout(2600);
p.on('pageerror',e=>console.error(e.message));
await p.setContent('<body class="eds-enterprise-ui"><div id="appShell"><main id="content"></main></div></body>');
for(const path of ["style.css","r37-final-ui.css","neon-edition.css","finance-enterprise.css","enterprise-design-system.css","enterprise-admin-detail.css","enterprise-academic-roles-v3.css","enterprise-finance-family-student-v4.css","enterprise-accessibility-v5.css","enterprise-sticky-headers-v7.css","enterprise-sticky-headers-v8.css","guardian-workspace.css","accountant-content.css","checkout.css","enterprise-workspace-sky-theme.css"])await p.addStyleTag({path});
for(const path of ['guardian-workspace.js','checkout.js','finance-core.js'])await p.addScriptTag({path});
await p.evaluate(async()=>{
 window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
 const child={id:'a',class_name:'Basic 1',full_name:'Example Student',statement:{outstanding:100,accounts:[{id:'f1',term_name:'Term 1',academic_year_name:'2026/27',balance:100}]}};
 window.ops=[];
 window.fetch=async(u,o)=>{const {op,lines}=JSON.parse(o.body);ops.push({op,lines});
 if(op==='quote'){
  const school=lines.reduce((sum,l)=>sum+l.pesewas,0),total=Math.ceil((school+50)*10000/9805);
  return Response.json({school,total,service:total-school});
 }
 return Response.json(op==='workspace'?{children:[child]}:op==='list'?{enabled:true,orders:[],school:'Example Academy',code:'ABC-000001'}:{url:'https://example.invalid'})};
 window.EdusentiaShell={state:{view:'family_fees',session:{user:{}},boot:{tenant:{name:'Example Academy'}}},role:()=>'parent_guardian',featureEnabled:()=>true,escapeHtml:String,certified:async()=>({children:[child]})};
 await EdusentiaFamily.menu().find(m=>m.id==='family_fees').render();
});
const check=async()=>{let overflow=await p.evaluate(()=>[...document.querySelectorAll('dialog,dialog *')].filter(x=>x.clientWidth>3&&x.scrollWidth>x.clientWidth+2&&!['INPUT','SELECT'].includes(x.tagName)).map(x=>[x.tagName,x.className,x.scrollWidth,x.clientWidth]));assert.deepEqual(overflow,[],width+'px overflow '+JSON.stringify(overflow.slice(0,6)))};
assert.equal(await p.locator('.school-momo').count(),0);
await p.getByRole('button',{name:'Pay Now'}).click();
await p.locator('.gw-checkout input').fill('15.25');await check();
await p.locator('.gw-checkout button[type=submit]').click();
await p.getByText('Continue to Paystack').waitFor();
assert.equal(await p.getByText('Choose amounts by term').isVisible(),false);
await p.getByText('Total to Pay · GHS 16.07').waitFor().catch(async error=>{
 console.log('Synthetic review',await p.locator('.gw-checkout .review').innerText(),await p.evaluate(()=>window.ops));
 throw error;
});
assert(await p.getByText('Platform & Processing Fee · GHS 0.82').isVisible());await check();
await p.screenshot({path:'../qa/school-fees/checkout-dialog-'+width+'.png'});
await p.getByText('Change amounts').click();
await p.getByText('Pay full balances').click();
await p.locator('.gw-checkout button[type=submit]').click();await p.getByText('Total to Pay · GHS 102.50').waitFor();
assert.equal(await p.evaluate(()=>ops.some(o=>o.op==='start')),false);
await p.keyboard.press('Escape');await p.locator('.gw-checkout').waitFor({state:'detached'});
await p.evaluate(()=>{document.querySelector('#appShell').className='accounts-portal';EdusentiaFinanceRuntime.rpc=async()=>({student:{full_name:'Student Example',admission_no:'ABC000000-STD'},outstanding:1085,accounts:[1,2].map(i=>({academic_year_name:'2026/2027',term_name:'Term '+i,class_name:'Basic 3',term_fee:550,paid:5,balance:545,status:'partial'})),payments:[{receipt_no:'PAY-00001447',amount:10,reference:'ABC'.repeat(18),transaction_date:'2026-12-10',method:'mobile_money'}]})});
await p.addScriptTag({path:'finance-accounts.js'});
await p.evaluate(()=>EdusentiaFinanceAccounts.openStatement('example'));
await check();
assert.equal(await p.locator('td[data-tone]').count(),6);
assert(await p.evaluate(()=>Math.abs(financeDialog.clientWidth-financeDialog.firstElementChild.clientWidth)<=2));
console.log('PASS checkout and statement at',width);
if([390,1440].includes(width))await p.screenshot({path:'../qa/school-fees/checkout-statement-'+width+'.png'});
await p.getByRole("button",{name:"Close",exact:true}).click();
await p.evaluate(()=>{const f=EdusentiaFinanceRuntime;const d=f.dialog('Fee receipt');document.getElementById('financeDialogBody').innerHTML=f.miniTable(['Fee','Paid','Balance'],[['GHS 220.00','GHS 40.00','GHS 180.00']]);d.showModal()});
await check();
assert.equal(await p.locator('td[data-tone]').count(),3);
await p.keyboard.press('Escape');
await p.evaluate(async()=>{
 const host=document.getElementById('content');
 host.replaceChildren();
 window.fetch=async(_,o)=>{
  const body=JSON.parse(o.body);
  if(body.op!=='list')throw Error('Unexpected action');
  return Response.json({school:'Example School',code:'FQA-000001',staff:true,canAdjust:true,orders:
    ['waiting','review','failed','confirmed'].map((state,i)=>({
      state:'posted',ref:'SFEE-FQA-000001-'+String(i).repeat(32),amount:100,created:new Date(),receipts:[],
      settlement:{state},cases:state==='confirmed'?[{kind:'settlement',status:'matched',outcome:'matched'}]:[]
    }))});
 };
 await mountSchoolFees(host);
});
assert.deepEqual(await p.locator('.settlement-status strong').allTextContents(),['Awaiting settlement','Under review','Settlement failed','Settlement confirmed']);
assert.equal(await p.locator('.advanced-reconciliation input:visible').count(),0);
await p.locator('.advanced-reconciliation summary').first().click();
assert.equal(await p.locator('.advanced-reconciliation input:visible').count(),1);
assert(await p.locator('.school-momo').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
await p.close();
}await browser.close()
})().catch(e=>{console.error(e);process.exit(1)})