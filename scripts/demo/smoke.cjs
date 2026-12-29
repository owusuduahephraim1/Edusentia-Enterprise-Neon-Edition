const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('public-site/demo/index.html','utf8');
const origin = 'https://preview.invalid/demo/';
const cases = {
  system_admin: ['certificates', 'Nana Yeboah'],
  principal: ['attendance_navigator', 'attendance'],
  class_teacher: ['attendance', 'attendance'],
  subject_teacher: ['sba_scores', 'Score entry register'],
  accountant: ['dashboard', 'GHS|GH₵|collected|Accountant'],
  parent_guardian: ['family_fees', 'Akosua Ofori']
};

async function smoke(browser,role,width) {
  const page = await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('popup',popup=>{errors.push('Unexpected popup');popup.close()});
  page.on('dialog',d=>d.accept());
  // No preview traffic reaches any real website, even when a regression occurs.
  await page.context().route('**/*',route=>{
    const req=route.request();
    if(req.url().split('#')[0]===origin && req.resourceType()==='document')
      return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    errors.push('Unexpected request: '+req.resourceType());
    return route.abort();
  });
  const [view,expected]=cases[role];
  console.log(role,width,view);
  await page.goto(origin+'#'+role);
  await page.waitForFunction(r=>window.EdusentiaShell?.role()===r && document.querySelector('#syncLabel')?.textContent==='Demo',role);
  assert.equal(await page.locator('#lobby section button').count(),6);
  await page.evaluate(v=>EdusentiaShell.navigate(v),view);
  await page.waitForFunction(pattern=>new RegExp(pattern,'i').test(document.querySelector('#content').innerText),expected);
  if(role==='subject_teacher')await page.locator('#content [data-enrollment] input').first().waitFor({state:'attached'});
  if(role==='system_admin'){
    for(const name of ['Nana Yeboah','Akosua Ofori','Ama Boateng']){
      if(name==='Ama Boateng')await page.locator('.reg-segment button').last().click();
      const button=page.locator('.reg-ledger tr').filter({hasText:name}).getByRole('button',{name:/Download/});
      const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);
      assert.match(download.suggestedFilename(),/^SRA-DEMO-.*\.pdf$/);
      assert.equal(fs.readFileSync(await download.path()).subarray(0,5).toString(),'%PDF-');
      const preview=page.locator('dialog[aria-label^="Demo certificate"]');
      await preview.waitFor();
      assert.ok(await preview.locator('img').evaluate(async i=>{await i.decode();return i.naturalWidth>1000}));
      await preview.getByText('Close',{exact:true}).click();
    }
    await page.evaluate(()=>EdusentiaShell.navigate('prospectus'));
    assert.equal(await page.locator('[data-prospectus-preview]').count(),3);
    await page.evaluate(()=>EdusentiaShell.navigate('id_cards'));
    await page.locator('[data-id-mode="staff"]').click();
    await page.locator('[data-id-preview]').first().click();
    await page.locator('#idPreviewDownload').waitFor();
    assert.ok(await page.evaluate(async()=> (await sampleReport()).size>10000));
  }
  if(role==='parent_guardian'){
    await page.locator('.gw-btn.momo').first().click();
    await page.locator('.gw-checkout input[type=number]').first().fill('10');
    await page.locator('.gw-checkout button').filter({hasText:'Review payment'}).first().click();
    const confirm=page.locator('.gw-checkout .review button').first();
    assert.match(await confirm.innerText(),/simulation/i);
    await confirm.click();
    await page.waitForFunction(()=>demoSchool.db.transactions.length>0);
    assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem(demoSchool.key)).transactions.length>0));
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const failures=[];
    for(const width of [1440,390]) for(const role of Object.keys(cases)){
      try{await smoke(browser,role,width)}catch(error){console.error(role,width,error);failures.push(role+' '+width)}
    }
    assert.deepEqual(failures,[]);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
