// Usage: node scripts/archive-colour-check.cjs generated-demo.html [evidence-directory]
const {chromium}=require('playwright');
const {readFileSync,mkdirSync}=require('node:fs');
const assert=require('node:assert/strict');
// Only the in-memory test page exposes the renderer for boundary fixtures.
const call='chart(byId("prScores")||plot,metrics?.class_performance,"average");';
const source=readFileSync(process.argv[2],'utf8');
const original=source.slice(source.lastIndexOf('<script>',source.indexOf(call))+8,source.indexOf('</script>',source.indexOf(call)));
const digest=s=>require('node:crypto').createHash('sha256').update(s).digest('base64');
assert.ok(source.includes(digest(original)));
const fixture=original.replace(call,
 'window.qaChart=items=>chart(byId("prScores")||plot,items,"average");'+call);
const html=source.replace(digest(original),digest(fixture)).replace(original,()=>fixture),dir=process.argv[3];
if(dir)mkdirSync(dir,{recursive:true});
async function check(browser,[role,school,width]){
 const p=await browser.newPage({viewport:{width,height:width<600?844:960},serviceWorkers:'block',reducedMotion:'reduce'});
 const errors=[];
 p.setDefaultTimeout(12000);
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:html}):r.abort());
 const shot=async name=>{
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,name+' overflow');
   if(dir)await p.screenshot({path:dir+'/'+role+'-'+width+'-'+name+'.jpg',type:'jpeg',quality:90,animations:'disabled'});
 };
 try{
  await p.goto('https://preview.invalid/demo/?school='+school+'#'+role);
  await p.waitForFunction(r=>window.EdusentiaShell?.role()===r&&document.querySelector('#syncLabel')?.textContent==='Demo',role);
  await p.waitForTimeout(850);
  if(role==='principal'){
   const bar=p.locator('.pr-mean rect').first();
   await bar.waitFor();
   await bar.evaluate(x=>x.scrollIntoView({block:'center'}));
   assert.ok(await bar.evaluate(x=>x.getBoundingClientRect().width<90&&x.getBoundingClientRect().width>30));
   assert.ok(await bar.evaluate(x=>Math.abs(x.getBoundingClientRect().height-parseFloat(x.parentElement.textContent)*1.8)<0.11));
   await shot('dashboard');
   const render=items=>p.evaluate(items=>window.qaChart(items),items);
   const values=()=>p.locator('.pr-mean rect').evaluateAll(list=>list.map(x=>Number((x.height.baseVal.value/1.8).toFixed(1))));
   await render([{class_name:'Basic 3',average:69}]);
   assert.deepEqual(await values(),[69]);
   assert.equal(await p.locator('.pr-mean text').textContent(),'69.0%');
   assert.ok(await bar.evaluate(x=>{const r=x.getBoundingClientRect(),c=x.closest('.pr-score-bars').getBoundingClientRect();return Math.abs(r.x+r.width/2-c.x-c.width/2)<1}));
   await shot('single');
   await render([69,89.5,53,76,82].map((average,i)=>({class_name:'Basic '+(i+1),average})));
   assert.deepEqual(await values(),[69,89.5,53,76,82]);
   await shot('many');
   await render([0,null,'',100,101,-1].map((average,i)=>({average,class_name:'Long class name <test> '+i})));
   assert.deepEqual(await values(),[0,100]);
   assert.equal(await p.locator('.pr-unscored').count(),4);
   assert.equal(await p.locator('.pr-mean test').count(),0);
   await shot('limits');
   await render([]);
   assert.deepEqual(await values(),[]);
   assert.ok(await p.getByText('No recorded results for this term.',{exact:true}).count());
  }
  await p.evaluate(()=>{window.EdusentiaShell.navigate('archive_records')});
  const tabs=p.locator('.ar-root nav button');
  await tabs.first().waitFor();
  const labels=await tabs.allTextContents();
  assert.ok(await tabs.evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth+1&&n.parentElement.scrollWidth<=n.parentElement.clientWidth+1)),"clipped archive tabs");
  assert.equal(labels.includes('Attendance'),role!=='subject_teacher');
  assert.equal(labels.includes('Documents'),['system_admin','principal'].includes(role));
  assert.equal(await tabs.locator('svg').count(),labels.length);
  for(const section of labels){
   await p.locator('.ar-root nav button').filter({hasText:section}).click();
   await p.waitForTimeout(225);
   if(['Attendance','Overview','Documents','Activity Log'].includes(section)){
     assert.ok(await p.locator('#ar-page').innerText());
     continue;
   }
   const row=p.locator('#ar-output .ar-line').first();
   await row.waitFor();
   await row.evaluate(x=>x.scrollIntoView({block:'center'}));
   await shot(section.replaceAll(' ','-'));
   if(section==='Class Performance'){
    const bar=row.locator('progress');
    assert.ok(await bar.evaluate(x=>x.value===Number(x.previousElementSibling.textContent.split(' ')[1])&&x.max===100));
    const filter=p.locator('[data-field=subject]');
    await filter.selectOption({index:1});
    assert.equal(await p.locator('#ar-output .ar-line').count(),1);
    assert.equal(await row.locator('.ar-subject').textContent(),await filter.inputValue());
   }else{
    const colours=await row.evaluate(x=>['.ar-person','.ar-class','.ar-year','.ar-term','.ar-date','.ar-score'].map(k=>getComputedStyle(x.querySelector(k)).color));
    assert.ok(new Set(colours).size>=5,colours.join(','));
    const preview=row.locator('[data-ar^=view]');
    await preview.click();
    await p.locator('#ar-row0 .ar-subject').first().waitFor();
    await preview.click();
    assert.equal(await preview.locator('svg').count(),1);
   }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',role,school,width,labels.length,'tabs');
 }finally{await p.close()}
}
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
 const cases=[['principal','private-basic',1440],['principal','public-shs',390],['system_admin','private-shs',768],['class_teacher','public-basic',390],['subject_teacher','private-shs',1440]];
 await Promise.all([1,2].map(async()=>{while(cases.length){const args=cases.shift();try{await check(b,args)}catch(e){console.error(args,e);process.exitCode=1}}}));
 }finally{await b.close()}
})();
