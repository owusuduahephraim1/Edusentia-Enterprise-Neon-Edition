// Synthetic UI contract. All requests stay local, including verification and submission.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
async function registration(browser){
for(const main of [true,false]) for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:880},serviceWorkers:'block'});
  page.setDefaultTimeout(4000);
  let sent=[],scenario='ok';
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.hostname==='challenges.cloudflare.com'){
      return route.fulfill({contentType:'application/javascript',body:`
        window.turnstile={render:(sel,o)=>{o.callback("synthetic");window.refreshChallenge=()=>o.callback("synthetic");return 1},reset:()=>window.refreshChallenge()};
        window.${url.searchParams.get('onload')}();`});
    }
    if(url.pathname==='/api/public/school-registration'){
      sent.push(req.postDataJSON());
      const duplicate=scenario==='duplicate';
      return route.fulfill({status:duplicate?409:201,headers:{'access-control-allow-origin':'https://app.edusentia.com','access-control-allow-credentials':'true'},json:duplicate?{error:{code:'registration_already_open'}}:scenario==='invalid'?{}:{ok:true,registration:{id:'qa-001'},emailVerificationRequired:scenario!=='review'}});
    }
    const file='frontend'+(url.pathname==='/'?'/index.html':url.pathname);
    if(url.hostname==='app.edusentia.com'&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
    return route.abort();
  });
  for(const ownership of ['government','private'])for(const institutionType of ['basic_jhs','senior_high']){
    sent=[];
    scenario='ok';
    await page.goto('https://app.edusentia.com/'+(main?'?register=school':'register.html'));
    const f=page.locator('#registrationForm');
    await f.locator('[name=schoolName]').fill('Test School');
    await f.locator('[name=contactName]').fill('Example User');
    await f.locator('[name=contactEmail]').fill('qa@example.invalid');
    await f.locator('[name=institutionType]').selectOption(institutionType);
    assert.equal(await f.evaluate(form=>form.checkValidity()),false);
    await f.locator('[name=ownership]').selectOption(ownership);
    if(ownership==='government'&&institutionType==='basic_jhs'){
      for(scenario of ['duplicate','invalid']){
        await f.locator('[type=submit]').click();
        await page.waitForFunction(()=>document.querySelector('#registrationMessage').dataset.kind==='error');
        assert.match(await page.locator('#registrationMessage').innerText(),/may already be recorded/);
        assert(await f.isVisible());
      }
      sent=[];
    }
    scenario=ownership==='private'?'review':'ok';
    await f.evaluate(form=>{form.requestSubmit();form.requestSubmit()});
    await page.waitForFunction(()=>document.querySelector('#registrationSuccess:not(.hidden), #registrationMessage[data-kind=success]'));
    assert.equal(sent.length,1);
    assert.equal(sent[0].ownership,ownership);
    assert.equal(sent[0].institutionType,institutionType);
    assert.equal(sent[0].turnstileToken,'synthetic');
    assert(!await f.isVisible());
    if(scenario==='ok')assert(await page.locator('#registrationSuccessActions a[href*="applicant-status"],#registrationAlertActions a[href*="applicant-status"]').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS registration',main?'dialog':'standalone',width);
  await page.close();
}}
module.exports=registration;
if(require.main===module)(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROME_BIN});try{await registration(browser)}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
