import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

test('paired school wallet setup',()=>{
  assert.ok(readFileSync('frontend/settlement-setup.js').equals(readFileSync('school-fees/onboarding/settlement-setup.js')));
});

async function scenario(){
  const check=(ok,label)=>{if(!ok)throw Error(label)};
  const host=document.querySelector('main'),find=s=>host.querySelector(s);
  window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
  window.EdusentiaShell={role:()=>'system_admin',state:{view:'school_payments',session:{}}};
  const code='MCK-000001',school='Sample School',calls=[];
  const orders=Array.from({length:7},(_,i)=>({
    state:i===2?'failed':'posted',amount:12500,created:'2026-12-0'+(i+1),ref:'SFEE-'+code+'-'+'a'.repeat(32)+i,
    receipts:[{receipt:'REC-'+i,pesewas:12500}],reviewRole:'admin',cases:i===1?[{kind:'settlement',status:'matched',outcome:'matched'}]:[],
    payoutReview:i===0?{submitted:new Date().toISOString(),id:'mock'}:null
  }));
  const ledger={code,school,staff:true,canAdjust:true,orders,more:false,enabled:false,
    approval:{eligible:false,switchedOn:false,merchant:{verified:true,masked:'•••• 0123',network:'MTN'}},
    pilot:{personal:true,expires:'2020-01-01',available:false,holder:'Test wallet'}};
  const setup={role:'system_admin',name:school,code,ready:true,automatic:true,checks:{inactive:true,payments:true,settlements:true,exceptions:true}};
  window.fetch=async(_,options)=>{
    const req=JSON.parse(options.body);calls.push(req.op);
    return {ok:true,json:async()=>req.op==='status'?setup:ledger};
  };
  const slot=document.createElement('div');host.append(slot);
  check(await window.schoolSettlementSetup(slot),'setup');
  await window.mountSchoolFees(host);
  const work=find('.sp-work');
  const visit=i=>{
    work.querySelectorAll('[role=tab]')[i].click();
    check(!work.querySelectorAll('[role=tabpanel]')[i].hidden,'open '+i);
    check(work.scrollWidth<=work.clientWidth+1,'overflow '+i+' width '+work.scrollWidth+' vs '+work.clientWidth);
  };
  visit(0);
  check(find('.sp-state').innerText.includes('Pilot expired'),'collection state');
  check(find('.op-reviews strong').textContent==='1','independent review count');
  check(find('.ledger-summary').children.length===5,'cards');
  visit(1);
  const form=slot.shadowRoot.querySelector('form');
  form.elements.wallet.value='0240000123';form.elements.wallet.dispatchEvent(new Event('input'));
  check(form.innerText.includes('•••• 0123'),'masked preview');
  form.elements.mode.value='link';form.elements.mode.onchange();
  check(form.elements.destination.required,'verified link required');
  visit(2);check(!find('.sp-pilot').open&&find('.wallet-settings button:last-child').hidden,'expired pilot');
  visit(3);check(work.querySelectorAll('.payment').length===6,'page length');
  find('.op-action').click();
  const pendingForm=find('.payment .payout-evidence');
  check(pendingForm.querySelector('.payout-close').textContent==='Withdraw request'&&!pendingForm.querySelector('button[type=submit]'),'pending request is withdraw only');
  check([...work.querySelectorAll('.payout-evidence button[type=submit]')].every(b=>b.textContent==='Submit for independent review'),'admin cannot confirm any payout');
  check(work.scrollWidth<=work.clientWidth+1,'expanded width');
  const input=find('input[type=search]');input.value='REC-3';input.oninput();
  check(work.querySelectorAll('.payment').length===1,'receipt search');
  input.value='';input.oninput();const date=find('input[type=date]');date.value='2026-12-06';date.onchange();
  check(work.querySelectorAll('.payment').length===2,'date search');
  visit(4);check(work.innerText.includes('No approval events'),'empty history');
  visit(1);check(form.elements.wallet.value==='0240000123','preserve edits');
  setup.request={phase:'review',mode:'link',last4:'0123',history:[{phase:'review',changed:'2026-12-29'}]};
  form.querySelector('[data-op=status]').click();await new Promise(r=>setTimeout(r,10));
  visit(4);check(find('.sp-event').innerText.includes('Accountant review'),'updated history');
  visit(0);find('.op-failed').click();check(work.querySelectorAll('.payment').length===1,'failed filter');
  check(calls.every(op=>op==='list'||op==='status'),'no writes');
}
const chrome=['/usr/bin/google-chrome','/usr/lib/chromium/chromium'].find(existsSync);
for(const width of [320,390,768,1024,1440,1920])test('admin payment workspace at '+width,{skip:!chrome&&!process.env.GITHUB_ACTIONS},()=>{
  const dir=mkdtempSync(join(tmpdir(),'admin-'));
  try{
    const file=join(dir,'test.html');
    writeFileSync(file,`<!doctype html><base href="${pathToFileURL(process.cwd()+'/frontend/')}">
      <link rel="stylesheet" href="school-admin.css"><script src="checkout.js"></script><script src="settlement-setup.js"></script>
      <link rel="stylesheet" href="accountant-content.css"><link rel="stylesheet" href="checkout.css"><style>body{margin:0;width:${width}px;font-family:Arial,sans-serif}</style><body class="eds-enterprise-ui"><div id="appShell" class="sa-admin"><nav id="mainNav"><button data-view="dashboard" class="nav-item active"></button></nav>
      <div id="pageTitle"></div><div id="pageSubtitle"></div><main id="content" data-sa-view="school_payments"></main></div>
      <script>(${scenario})().then(()=>document.body.textContent='PASS',err=>document.body.textContent=err.stack||String(err))</script>`);
    const html=execFileSync(chrome,['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--user-data-dir='+dir,
      '--window-size='+width+',900','--virtual-time-budget=4000','--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']});
    assert.match(html,/<body[^>]*>PASS<\/body>/);
  }finally{rmSync(dir,{force:true,recursive:true})}
});
