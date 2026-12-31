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

// Simulate a slow connection that has delivered the splash but no scripts.
async function checkSplash(browser,width) {
  const page=await browser.newPage({viewport:{width,height:850},serviceWorkers:'block'});
  try {
    const prefix=html.slice(0,html.indexOf('<script>'));
    const requests=[];
    await page.route('**/*',route=>{
      if(route.request().url()===origin && route.request().resourceType()==='document')
        return route.fulfill({contentType:'text/html; charset=utf-8',body:prefix+'</body></html>'});
      requests.push(route.request().resourceType());
      return route.abort();
    });
    await page.goto(origin);
    const logo=page.locator('#loader .loader-mark');
    await logo.waitFor({state:'visible',timeout:5000});
    assert.ok(await logo.evaluate(async img=>{
      await img.decode();
      const box=img.getBoundingClientRect();
      return img.src.startsWith('data:image/svg+xml;base64,') && img.naturalWidth>0 &&
        img.naturalHeight>0 && box.left>=0 && box.right<=innerWidth && box.top>=0 && box.bottom<=innerHeight;
    }));
    assert.deepEqual(requests,[]);
    console.log('PASS embedded startup logo before scripts at',width);
  } finally { await page.close(); }
}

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
    if([origin,origin+'?view=teacher-library'].includes(req.url().split('#')[0]) && req.resourceType()==='document')
      return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    errors.push('Unexpected request: '+req.resourceType());
    return route.abort();
  });
  const [view,expected]=cases[role];
  console.log(role,width,view);
  await page.goto(origin+'#'+role);
  await page.waitForFunction(r=>window.EdusentiaShell?.role()===r && document.querySelector('#syncLabel')?.textContent==='Demo',role);
  assert.equal(await page.locator('#lobby section button').count(),6);
  if(width===390&&role==='system_admin'){
    await page.locator('#menuButton').click();
    await page.locator('#sidebar.open').waitFor();
    const buttons=page.locator('#sandbox button');
    assert.equal(await buttons.count(),2);
    assert.ok(await buttons.evaluateAll(items=>items.every(b=>
      b.clientHeight>=44 && b.scrollWidth<=b.clientWidth+1 && b.offsetTop===items[0].offsetTop
    )));
    await page.keyboard.press('Escape');
  }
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
  if(['class_teacher','subject_teacher'].includes(role)){
    await page.goto(origin+'?view=teacher-library');
    assert.equal(await page.locator('#lobby section button').count(),2);
    const link=page.locator('#lobby header a');
    assert.equal(await link.getAttribute('href'),'https://app.edusentia.com/?register=school');
    const identity=role==='class_teacher'?'Class Teacher':'Subject Teacher';
    await page.locator('#lobby section button').filter({hasText:identity}).click();
    await page.locator('#teacherLibraryYear').waitFor({state:'attached'});
    assert.equal(await page.evaluate(()=>EdusentiaShell.role()),role);
    if(width===390)await page.locator('#menuButton').click();
    await page.locator('#sandbox button').first().click();
    await page.locator('#lobby section button').nth(5).waitFor();
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

async function profiles(browser,width){
 const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'});
 const errors=[];
 page.setDefaultTimeout(8000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
   if(r.request().resourceType()==='document'&&r.request().url().split('?')[0].split('#')[0]===origin)return r.fulfill({contentType:'text/html; charset=utf-8',body:html});
   errors.push('unexpected network request');return r.abort();
 });
 try{
  await page.goto(origin);
  await page.locator('[data-school="public"]').click();
  await page.locator('[data-school="shs"]').click();
  await page.locator('.demo-selected strong').filter({hasText:'Sunridge Senior High School'}).waitFor();
  assert.ok(await page.evaluate(()=>document.querySelector('#lobby').scrollWidth<=innerWidth+1));
  for(const school of ['public-shs','private-basic','public-basic','private-shs']){
   const shs=school.endsWith('shs'),gov=school.startsWith('public');
   const learner=html.includes('window.EdusentiaLearner=');
   await page.goto(origin+'?school='+school);
   await page.locator('#lobby section button').first().waitFor();
   assert.equal(await page.locator('#lobby section button').count(),learner&&shs?7:6);
   for(const role of ['accountant','principal','system_admin','class_teacher','subject_teacher','parent_guardian',...(learner&&shs?['student']:[])]){
    console.log('Profile',school,width,role);
    await page.goto(origin+'?school='+school+'#'+role);
    await page.waitForFunction(r=>window.EdusentiaShell?.role()===r&&document.querySelector('#syncLabel')?.textContent==='Demo',role);
    const bell=page.locator('#notificationButton > svg.demo-bell');
    await bell.waitFor({state:'visible'});
    assert.ok(await bell.evaluate(svg=>{
      const rect=svg.getBoundingClientRect(),path=svg.querySelector('path');
      return rect.width>=18&&rect.height>=18&&rect.right<=innerWidth&&path.getTotalLength()>30&&
        !['none','transparent','rgba(0, 0, 0, 0)'].includes(getComputedStyle(path).stroke);
    }),school+' '+role+' bell');
    if(role==='parent_guardian'||role==='student'){
      await page.evaluate(()=>EdusentiaShell.setUnread(3));
      assert.equal(await page.locator('#notificationBadge').innerText(),'3');
      assert.ok(await bell.isVisible());
      await page.evaluate(()=>EdusentiaShell.setUnread(0));
      assert.ok(await page.locator('#notificationBadge').isHidden());
      assert.ok(await bell.isVisible());
    }
    const actual=await page.evaluate(()=>[demoSchool.data.tenant.verified_ownership,EdusentiaSHS.eligible(),demoSchool.key,EdusentiaShell.featureEnabled('finance_fees')]);
    assert.deepEqual(actual,[gov?'government':'private',shs,'edusentia.school.sandbox.3.'+school,!gov]);
    if(role==='system_admin'){
      if(learner){
       assert.equal(await page.locator('[data-view="shs_board"]').count(),shs?1:0);
       if(shs){
        await page.evaluate(()=>EdusentiaShell.navigate('shs_board'));
        await page.locator('#lr-create').waitFor();
        await page.locator('.lr-form select[name=kind]').selectOption('resource');
        await page.locator('.lr-form input[name=title]').fill('Study outline');
        await page.locator('.lr-form textarea').fill('Revise the chapter on gravity.');
        await page.locator('.lr-form button').click();
        await page.locator('[data-remove]').first().waitFor();
       }
      }
      await page.evaluate(()=>EdusentiaShell.navigate('ghana_standards'));
      const field=page.locator('#ghForm select[name=ownership]');
      await field.waitFor();
      assert.equal(await field.inputValue(),gov?'government':'private');
      assert.ok(await field.isDisabled());
      assert.equal(await page.locator(".gh-stat strong").first().textContent(),"24");
      await page.evaluate(()=>EdusentiaShell.navigate('academics'));
      await page.locator('#academicPanel').waitFor();
      const tab=page.locator('[data-institution-academic-tab="shs-programmes"]');
      if(shs){
        await tab.click();await page.locator('.sp-tabs').waitFor();
        for(const i of [1,2,3])await page.locator('.sp-tabs button').nth(i).click();
        await page.locator('[name="candidate"]').selectOption({index:1});
        await page.locator('.sp-evidence .sp-row').first().waitFor();
        await page.evaluate(async()=>{
          await EdusentiaApi.shsAction('place',{student_id:'test-2',academic_year_id:'year',programme_id:'p1',level_id:'p11',class_id:'class',choices:['s7','s8','s9']});
          await EdusentiaApi.shsAction('schedule',{academic_year_id:'year',class_id:'class',programme_id:'p0',subject_id:'s4',teacher_id:'owner',day_of_week:'Monday',period_start:'13:00',period_end:'13:45'});
        });
        assert.ok(await page.evaluate(async()=> (await sampleReport()).size>10000));
      }else assert.equal(await tab.count(),0);
    }
    if(role==='class_teacher'||role==='subject_teacher'){
      const hero=page.locator('.td-welcome');
      await hero.waitFor({state:'visible'});
      assert.ok(await hero.evaluate(el=>{
        const art=el.querySelector('.td-art');
        return getComputedStyle(el).display==='flex'&&art&&getComputedStyle(art).position==='absolute'&&
          art.getBoundingClientRect().width<=el.getBoundingClientRect().width*.5;
      }),school+' '+role+' dashboard presentation');
      // Some demo classes have no published marks. Exercise all four chart colours anyway.
      assert.ok(await page.evaluate(()=>{
        const probe=document.createElement('div');
        probe.style.cssText='position:absolute;left:-10000px;width:500px';
        probe.innerHTML='<div class="td-bars">'+
          '<div><i style="height:50px"></i></div>'.repeat(4)+
          '</div><div class="td-task"><span>Class</span></div><span class="teacher-icon"></span>';
        document.querySelector('#content').append(probe);
        try{
          const paints=[...probe.querySelectorAll('i,.td-task span,.teacher-icon')].map(node=>{
            const css=getComputedStyle(node);
            if(!node.offsetWidth||!node.offsetHeight||
              (css.backgroundImage==='none'&&css.backgroundColor==='rgba(0, 0, 0, 0)'))return '';
            return css.backgroundImage+css.backgroundColor;
          });
          return paints.length===6&&paints.every(Boolean)&&new Set(paints.slice(0,4)).size===4;
        }finally{probe.remove()}
      }),school+' '+role+' chart colours, task badges and header icons');
    }
    if(role==='class_teacher'&&shs){
      assert.deepEqual(await page.evaluate(()=>[demoSchool.rows[2].shs_plan.programme,demoSchool.db.paths.lessons.length]),['General Arts',1]);
    }
    if(role==='accountant'&&gov){
      await page.locator('.pf-stats').waitFor();
      assert.doesNotMatch(await page.locator('.pf-stats').innerText(),/undefined|NaN/);
      await page.evaluate(()=>EdusentiaShell.navigate('funds_grant'));
      await page.locator('details.pf-entry form').waitFor({state:'attached'});
      assert.equal(await page.locator('select[name=fund] option').filter({hasText:'Free SHS'}).count(),shs?1:0);
      await page.evaluate(()=>EdusentiaApi.publicFunds({op:'record',kind:'grant',amount:100,purpose:'Demo reading fund',fund:'General',reference:'DEMO-NEW',year:new Date().getUTCFullYear(),requestId:'demo-test'}));
    }
    if(role==='principal'&&gov){
      await page.evaluate(()=>EdusentiaShell.navigate('funds_review'));
      await page.locator('[data-record="demo-test"] [data-act="approve"]').click();
      await page.locator('.pf-dialog input').fill('Records verified');
      await page.locator('.pf-dialog .pf-primary').click();
      await page.waitForFunction(()=>demoSchool.db.funds.find(x=>x.id==='demo-test')?.state==='approved');
    }
    if(role==='student'){
      await page.locator('.lr .gw-hero').waitFor();
      assert.equal(await page.locator('[data-view="learner_statement"]').count(),gov?0:1);
      assert.equal(await page.locator('[data-view="family_fees"],[data-view="children"],[data-view="finance"]').count(),0);
      assert.match(await page.locator('.lr').innerText(),/Recent results/);
      assert.match(await page.locator('.lr').innerText(),/Exams and events/);
      for(const section of ['profile','results','progress','assignment','resource','attendance','schedule','calendar','readiness']){
        await page.evaluate(s=>EdusentiaShell.navigate("learner_"+s),section);
        await page.locator('.lr .gw-card').first().waitFor();
        if(section==='results'){
          const results=page.locator('.lr #lr-detail');
          await results.locator('progress').first().waitFor();
          // Website builds may still be testing the previous verified Pages release.
          if(html.includes('lr-score lr-summary')||process.env.REQUIRE_SUMMARY_RESULTS==='1'){
            const summaries=results.locator('.lr-summary');
            assert.equal(await summaries.count(),7);
            assert.equal(await summaries.locator('em').count(),7);
            assert.match(await summaries.first().innerText(),/68\.5%/);
            assert.doesNotMatch(await results.innerText(),/class test|group work|project|examination|component scores/i);
            assert.equal(await results.locator('.gw-row').count(),0);
          }
        }
        if(section==='readiness')await page.getByText('University admission guidance · Ghana',{exact:true}).waitFor();
        if(html.includes('class="lr-banner"')){
          await page.locator('.lr .lr-banner').waitFor();
          if(section==='results')assert.ok(await page.locator('.lr-score progress').count()>1);
          if(section==='schedule')assert.ok(await page.locator('.lr-week .lr-lesson').count()>1);
          if(section==='profile'||section==='attendance')assert.equal(await page.locator('.lr-four .lr-item').count(),4);
        }
        if(section==='resource')assert.match(await page.locator('.lr').innerText(),/Study outline/);
        assert.doesNotMatch(await page.locator('.lr').innerText(),/Yaw Ofori|Unable to display/);
        assert.ok(await page.evaluate(()=>document.querySelector('.lr').scrollWidth<=document.querySelector('.lr').clientWidth+3),section);
      }
    }
    if(role==='parent_guardian'||role==='student'){
      await page.evaluate(()=>{
        window.guardianReportText=[];
        const ctx=CanvasRenderingContext2D.prototype,write=ctx.fillText;
        ctx.fillText=function(value,...args){
          window.guardianReportText.push(String(value));
          return write.call(this,value,...args);
        };
        EdusentiaShell.navigate(EdusentiaShell.role()==='student'?'learner_reports':'family_reports');
      });
      const button=page.getByRole('button',{name:'Download PDF',exact:true});
      await button.waitFor({state:'visible'});
      const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);
      assert.match(download.suggestedFilename(),/\.pdf$/i);
      const pdf=fs.readFileSync(await download.path());
      assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
      assert.ok(pdf.length>10000);
      const words=await page.evaluate(()=>window.guardianReportText);
      const expected=shs?['30%','70%','University Admission Status (Ghana)','Credit Pass (Eligible)',
        'Minimum Credit Pass (Eligible)','Below Credit (Not eligible)','Fail']:['50%','INTERPRETATION'];
      for(const label of expected)assert.ok(words.includes(label),school+' missing '+label);
      if(shs){
        if(html.includes('put(ctx,"Programme:",')){
          const start=words.indexOf('Class:');
          assert.deepEqual(words.slice(start,start+5),['Class:','SHS 1','Programme:','General Science','Academic Year:']);
        }
        assert.ok(!words.includes('INTERPRETATION'));
        assert.ok(!words.includes('50%'));
      }else{
        assert.ok(!words.includes('Programme:'));
        assert.equal(words.filter(s=>s==='50%').length,2);
        assert.ok(!words.includes('University Admission Status (Ghana)'));
      }
      console.log('PASS Download PDF',role,school,width,download.suggestedFilename());
    }
    if(role==='parent_guardian'&&gov)assert.doesNotMatch(await page.locator('#sidebar').textContent(),/Fees & Payments/);
   }
  }
  assert.deepEqual(errors,[]);
 }finally{await page.close()}
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const width of [360,390,1440])await checkSplash(browser,width);
    const failures=[];
    for(const width of [1440,390]) for(const role of Object.keys(cases)){
      try{await smoke(browser,role,width)}catch(error){console.error(role,width,error);failures.push(role+' '+width)}
    }
    assert.deepEqual(failures,[]);
    for(const width of [390,1440])await profiles(browser,width);
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
