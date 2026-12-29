import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('protected checkout assets agree with Pages',()=>{
  for(const name of ['checkout.js','checkout.css'])
    assert.ok(readFileSync('frontend/'+name).equals(readFileSync('school-fees/'+name)));
});

// Only local assets and synthetic rows. Exercise the actual sidebar and finance tabs.
async function scenario(){
  const check=(ok,name)=>{if(!ok)throw Error(name)};
  const byId=id=>document.getElementById(id);
  const get=s=>document.querySelector(s);
  const click=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text).click();
  const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
  let pending=7,fail=false,role='accountant',late;
  const calls=[];
  window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
  window.fetch=async(_,options)=>{
    const req=JSON.parse(options.body);
    calls.push(req);
    check(!req.tenant&&options.credentials==='include','tenant or session');
    if(req.op==='onlineCount')return {ok:true,json:()=>({pending})};
    if(req.op==='payoutReview'&&req.action==='decline'){
      pending--;return {ok:true,json:()=>({state:'closed'})};
    }
    if(req.op!=='onlinePage'||fail)return {ok:false};
    if(req.query==='delay')await new Promise(resolve=>late=resolve);
    const selected=req.filter==='start'?'reviews':req.filter;
    const total=req.query==='none'?0:selected==='reviews'?pending:10;
    const orders=Array.from({length:Math.min(6,Math.max(0,total-6*req.page))},(_,i)=>({
      state:'posted',amount:150,created:'2026-12-20',ref:'SFEE-MCK-000001-'+'a'.repeat(32)+(i+6*req.page),
      receipts:[{receipt:'MCK-RCP-2026-000001',pesewas:150}],reviewRole:'accountant',payoutReview:{submitted:new Date().toISOString(),id:'mock'}
    }));
    return {ok:true,json:()=>({staff:true,school:'Mock',code:'MCK-000001',pending,selected,total,orders,
      page:req.page,settled:2,waiting:1,posted:10,gross:1500})};
  };
  const dashboard={id:'dashboard'};
  window.EdusentiaShell={role:()=>role,state:{session:{},boot:{}},orderedNavItems:()=>[dashboard],navigate:()=>dashboard.render()};
  window.EdusentiaFinanceRuntime={S:{},byId,register(){},heading(){},schoolName:()=>'Mock',esc:String,money:String,
    rpc:async name=>name==='finance_session_capabilities'?{finance_read:true}:{metrics:{},rows:[],statements:[]}};
  for(const file of ['checkout','finance-accounts','tenant-accountant-dashboard-v1']){
    const script=document.createElement('script');
    script.src=file+'.js';
    await new Promise((resolve,reject)=>{script.onload=resolve;script.onerror=reject;document.head.append(script)});
  }
  await tick();
  check(get('.review-count')?.textContent==='7'&&calls.length===1,'count only');
  byId('accountNav-online').click();await tick();
  check(document.querySelectorAll('.payment').length===6&&get('.online-ledger select').value==='reviews','six reviews');
  check(get('.online-ledger').scrollWidth<=get('.online-ledger').clientWidth,'overflow');
  const panel=get('.online-ledger'),host=byId('financeTabBody');
  const width=host.clientWidth;
  check(panel.clientWidth>=width-2,'ledger must fill the available finance workspace');
  check(get('.op-register').scrollWidth<=width,'register width');
  const metrics=[...document.querySelectorAll('.op-metric')];
  check(metrics.length===5,'all five totals');
  if(width>900){
    check(new Set(metrics.map(el=>el.offsetTop)).size===1,'desktop card alignment');
    check(get('.op-tools input').offsetTop===get('.op-tools select').offsetTop,'toolbar alignment');
  }
  check(!get('.payment details').open,'compact register');
  get('.op-action').click();
  check(get('.payment details').open&&get('.payout-evidence').open,'review form visible');
  check(get('.op-body').innerText.includes('SFEE-MCK-000001-'),'complete reference');
  check(panel.scrollWidth<=width,'expanded review width');
  click('Next');await tick();
  check(document.querySelectorAll('.payment').length===1&&calls.at(-1).page===1,'last page');
  get('.op-action').click();
  window.EdusentiaConfirm=async()=>false;
  click('Decline request');await tick();check(pending===7,'cancel');
  window.EdusentiaConfirm=async()=>true;
  click('Decline request');await tick();
  check(pending===6&&get('.review-count').textContent==='6'&&calls.at(-1).page===0,'refresh and clamp');
  const input=get('input[type=search]');
  input.value='delay';click('Search');await tick();
  input.value='none';click('Search');await tick();late();await tick();
  check(!get('.payment')&&document.body.innerText.includes('No matching payments'),'stale search');
  fail=true;click('Clear');await tick();check(document.body.innerText.includes('Could not load'),'error');
  fail=false;click('Refresh');await tick();check(get('.payment')&&calls.at(-1).filter==='all','retry');
  get('.op-settled').click();await tick();
  check(calls.at(-1).filter==='settled'&&get('.op-settled').getAttribute('aria-pressed')==='true','metric filter');
  // Render the real overview with an order that would otherwise expose
  // reconciliation, then check the separate pilot wallet approval.
  const content=document.createElement('script');
  content.src='accountant-content.js';
  await new Promise((resolve,reject)=>{content.onload=resolve;content.onerror=reject;document.head.append(content)});
  let setup=0;
  window.schoolSettlementSetup=()=>{setup++};
  for(const pilot of [false,true]){
    window.fetch=async()=>({ok:true,json:()=>({staff:true,canAdjust:true,
      review:pilot?{holder:'Synthetic',last4:'1234',expires:'2027-01-01'}:undefined,
      orders:[{state:'posted',ref:'test',amount:150,receipts:[],reviewRole:'accountant',payoutReview:{id:'mock',submitted:'2026-12-21'}}]})});
    host.dataset.section='overview';
    host.innerHTML='<div class="finance-filterbar"></div>';
    window.EdusentiaAccountContent.overview(host,{metrics:{}},{});
    await tick();
    check(host.querySelector('.ac-accounts')&&host.querySelector('.finance-metrics'),'overview retained');
    check(!host.querySelector('.payment,.payout-evidence,.advanced-reconciliation')&&!/Reconciliation|Pay school fees|Independent receipt review/i.test(host.innerText),'duplicate ledger on overview');
    check(host.innerText.includes('Independent pilot review')===pilot,'wallet approval preserved');
    check(!!host.querySelector('.school-momo')===pilot,'no empty checkout panel');
  }
  check(setup===2,'wallet setup retained');
  role='accounts_office';byId('mainNav').append(document.createElement('span'));await tick();
  check(!byId('accountNav-online'),'role change');
}
const chrome=['/usr/bin/google-chrome','/usr/lib/chromium/chromium'].find(existsSync);
for(const width of [320,390,768,1024,1440,1920])test('accountant online ledger at '+width,{skip:!chrome&&!process.env.GITHUB_ACTIONS},()=>{
  const dir=mkdtempSync(join(tmpdir(),'ledger-'));
  try{
    const file=join(dir,'test.html');
    writeFileSync(file,`<!doctype html><base href="${pathToFileURL(process.cwd()+'/frontend/')}">
      <link rel="stylesheet" href="finance-enterprise.css"><link rel="stylesheet" href="enterprise-finance-family-student-v4.css">
      <link rel="stylesheet" href="accountant-content.css"><link rel="stylesheet" href="checkout.css"><style>body{margin:0;width:${width}px;font-family:Arial,sans-serif}</style><body class="eds-enterprise-ui"><div id="appShell"><nav id="mainNav"><button data-view="dashboard" class="nav-item active"></button></nav>
      <div id="pageTitle"></div><div id="pageSubtitle"></div><main id="content"></main></div>
      <script>(${scenario})().then(()=>document.body.textContent='PASS',err=>document.body.textContent=err.stack||String(err))</script>`);
    const html=execFileSync(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--user-data-dir='+dir,
      '--window-size='+width+',900','--virtual-time-budget=4000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']});
    assert.match(html,/<body[^>]*>PASS<\/body>/);
  }finally{rmSync(dir,{force:true,recursive:true})}
});
