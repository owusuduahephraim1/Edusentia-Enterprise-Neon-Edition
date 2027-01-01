// node scripts/executive-colour-fields.cjs /path/to/generated-demo.html
// Check the cascade against actual synthetic portal markup without external requests.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium} = require('playwright');
const html = readFileSync(process.argv[2], 'utf8');
const cases = [
  ['principal','public-shs','dashboard',{Student:'student-name',Class:'class',Term:'term',Updated:'date'}],
  ['system_admin','private-basic','timetable',{Subject:'subject',Teacher:'teacher-name',Period:'date'}],
  ['class_teacher','public-basic','reports',{Student:'student-name',Class:'class',Term:'term',Average:'information'}],
  ['accountant','private-basic','dashboard',{Class:'class',Method:'programme',Receipt:'finance'}]
];

async function verify(browser,[role,school,view,fields]){
  const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'});
  try {
    await page.route('**/*', route => route.request().resourceType()==='document'
      ? route.fulfill({body:html,contentType:'text/html'}) : route.abort());
    await page.goto('https://preview.invalid/demo/?school='+school+'#'+role);
    await page.waitForFunction(r=>window.EdusentiaShell?.role()===r &&
      document.querySelector('#syncLabel')?.textContent==='Demo',role);
    await page.evaluate(v=>{window.EdusentiaShell.navigate(v)},view);
    const ring = role==='principal' ? '.pr-ring' : role==='accountant' ? '.ac-ring' : null;
    if(ring) await page.locator(ring).first().waitFor();
    for(const [label,token] of Object.entries(fields)){
      const selector = ['teacher-label','sa-label','pr-label','account-label','field']
        .map(attr=>'#content tbody td[data-'+attr+'="'+label+'"]').join(',');
      const cell = page.locator(selector).first();
      await cell.waitFor({state:'attached'});
      const [actual,expected] = await cell.evaluate((td,key)=>{
        const ink=getComputedStyle(td.querySelector('strong')||td).color;
        const hex=getComputedStyle(td).getPropertyValue('--edu-'+key).trim();
        const channels=hex.slice(1).match(/../g).map(x=>parseInt(x,16));
        return [ink,'rgb('+channels.join(', ')+')'];
      },token);
      assert.equal(actual,expected,role+' '+label);
    }
    if(ring){
      const chart=await page.locator(ring).first().evaluate(el=>getComputedStyle(el).backgroundImage);
      const keys=await page.locator(role==='principal'?'.pr-key span':'.ac-count')
        .evaluateAll(items=>items.map(el=>getComputedStyle(el,'::before').backgroundColor));
      assert.equal(new Set(keys).size,3);
      for(const colour of keys) assert.ok(chart.includes(colour),role+' missing '+colour);
    }
    console.log('PASS',role,view,Object.keys(fields).join(', '),ring||'');
  } finally { await page.close(); }
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  try {for(const scenario of cases) await verify(browser,scenario);}
  finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
