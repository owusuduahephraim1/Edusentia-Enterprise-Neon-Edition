from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
 for w in [320,390,1440]:
  for role in ['admin','accountant','parent']:
   page=b.new_page(viewport={'width':w,'height':850})
   page.set_default_timeout(2000)
   errors=[]
   page.on('pageerror',lambda x: errors.append(x))
   page.set_content('<main></main>')
   page.add_style_tag(path='school-fees/checkout.css')
   page.add_script_tag(path='school-fees/checkout.js')
   page.evaluate("""async role=>{
   window.EDS_MASTER_CONFIG={apiBaseUrl:'https://example.invalid'};
   window.fetch=async(u,opts)=>{
    const op=JSON.parse(opts.body);
    window.last=op;
    return {ok:true,json:async()=>op.op==='list'?{staff:role!=='parent',canAdjust:true,school:'Mock School',code:'MCK-000001',
    orders:[{state:'posted',amount:100,created:'2026-12-20',ref:'SFEE-MCK-000001-'+'a'.repeat(32),receipts:[],settlement:{state:role==='admin'?'waiting':'review'},reviewRole:role,payoutReview:role==='accountant'?{submitted:new Date().toISOString(),id:'mock'}:null}]}:{state:role==='admin'?'pending':'matched'}};
   };
   await window.mountSchoolFees(document.querySelector('main'))
   }""",role)
   d=page.locator('.payout-evidence')
   if role=='parent':assert not d.count()
   else:
    if role=='admin':d.locator('summary').click()
    for field,val in zip(d.locator('input').all(),['91','0.98','MTN123456']):field.fill(val)
    d.get_by_role('checkbox').check()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    if role=='accountant':
     page.evaluate('window.EdusentiaConfirm=async()=>false')
     d.get_by_text('Decline request').click()
     assert page.evaluate('last.op')=='list'
    send=d.locator('button[type=submit]')
    send.click()
    assert page.evaluate('last.action')==('submit' if role=='admin' else 'approve')
    assert page.evaluate('last.net')==98
    assert ('Submitted.' if role=='admin' else 'Confirmed by independent') in page.inner_text('body')
   assert not errors,errors
   print('PASS',w,role)
   page.close()
