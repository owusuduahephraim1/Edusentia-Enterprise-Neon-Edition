import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch({headless:true});
try{
 const p=await b.newPage();
 p.setDefaultTimeout(6000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.route('http://localhost/**',route=>route.fulfill({contentType:'text/html',body:'<main id="content"></main><dialog id="modal"></dialog>'}));
 await p.goto('http://localhost/');
 await p.clock.install();
 await p.evaluate(()=>{
  window.admin=true;window.calls=[];
  const context={enabled:true,academic_years:[{id:"y",name:"Year"}],terms:[{id:"t",name:"Term",academic_year_id:"y"}],
    scopes:["x","z"].map(subject_id=>({class_id:"c",term_id:"t",subject_id})),
    assignments:["x","z"].map(subject_id=>({class_id:"c",class_name:"Basic 1",subject_id,subject_name:subject_id}))};
  const roster={can_intervene:true,components:[{name:"Test",code:"TEST1",id:"test",required:true,weight:100,maximum_score:20}],
    rows:[{enrollment_id:"learner",student_name:"Synthetic learner",report_status:"draft",raw_scores:{test:10},report_version:1}]};
  const modal=()=>document.getElementById('modal');
  window.EdusentiaConfirm=async()=>true;
  window.EdusentiaParity={modal,closeModal:()=>modal().close(),openModal:(_,caption,body,buttons)=>{modal().innerHTML='<section id="modalBody" class="modal-body">'+body+'</section>'+buttons;modal().showModal()},
    registerView:x=>window.render=x.render,byId:id=>document.getElementById(id),role:()=>window.admin?'system_admin':'class_teacher',
    esc:String,loading:String,pageError:String,friendly:String,api:()=>({request:async(path,o)=>{
      const action=path.split('/').pop().split('?')[0];
      calls.push([action,o?.body]);
      if(action==='context')return {result:context};
      if(action==='roster')return {result:{...roster,writable:!admin}};
      if(action==='intervention-start')return {result:{entry_key:"synthetic",roster:{...roster,writable:true}}};
      if(action==='intervention-touch')return {result:{active:true}};
      if(action==='save')return {result:{saved:true,report_version:2}};
      if(action==='intervention-end')return {result:{closed:true}};
      throw Error('Unexpected action '+action);
    }})};
 });
 await p.addScriptTag({path:'frontend/sba-scores.js'});
 await p.evaluate(()=>render());
 const field=p.locator('[data-sba-component]');
 const locked=async()=>{
  assert.ok(await field.isDisabled());
  assert.ok(await p.isDisabled('#sbaSaveAll'));
  assert.equal(await p.locator('#sbaImport').count(),0);
 };
 await locked();
 await p.click('#sbaEnableAdmin');
 assert.ok(await p.isDisabled('#sbaConfirmEntry'));
 // Exercise the production stylesheet cascade, including full-width form fields.
 const styles=[];
 for(const [,file] of readFileSync('frontend/index.html','utf8').matchAll(/href="([\w.-]+\.css)[^"]*"/g)){
  styles.push(await p.addStyleTag({path:'frontend/'+file}));
 }
 for(const width of [1280,360]){
  await p.setViewportSize({width,height:800});
  const geometry=await p.locator('#sbaAbsent').evaluate(box=>{
   const label=box.labels[0],range=document.createRange();
   range.selectNodeContents(label.querySelector('span'));
   const line=range.getClientRects()[0],rect=box.getBoundingClientRect();
   return {gap:line.left-rect.right,offset:Math.abs(line.top+line.height/2-rect.top-rect.height/2),overflows:label.scrollWidth>label.clientWidth+1};
  });
  assert.ok(geometry.gap>=4&&geometry.gap<=12&&geometry.offset<=5&&!geometry.overflows,JSON.stringify({width,geometry}));
  console.log('PASS checkbox alignment',width,geometry);
 }
 await p.locator('label[for="sbaAbsent"] span').click();
 assert.ok(await p.isChecked('#sbaAbsent'));
 for(const style of styles)await style.evaluate(node=>node.remove());
 await p.setViewportSize({width:1280,height:800});
 await p.selectOption('#sbaReason','Other');
 assert.ok(await p.isDisabled('#sbaConfirmEntry'));
 await p.click('#sbaCancelEntry');
 await locked();
 async function enable(){
  await p.click('#sbaEnableAdmin');
  await p.selectOption('#sbaReason','Teacher on leave');
  await p.check('#sbaAbsent');
  await p.click('#sbaConfirmEntry');
  await p.waitForSelector('#sbaFinish');
  assert.ok(await field.isEnabled());
 }
 await enable();
 await field.fill('0');
 await p.click('#sbaSaveAll');
 const saved=await p.evaluate(()=>calls.find(c=>c[0]==='save')[1]);
 assert.equal(saved.entry_key,'synthetic');assert.equal(saved.components[0].raw_score,0);
 await p.click('#sbaFinish');await locked();
 await enable();await p.click('#sbaRefresh');await locked();
 await enable();await p.selectOption('#sbaSubject','z');await locked();
 await enable();await field.fill('14');
 await p.clock.fastForward(16*60*1000);await locked();
 assert.equal(await field.inputValue(),'14');
 await enable();assert.equal(await field.inputValue(),'14');
 await p.evaluate(()=>document.getElementById('content').innerHTML='Other workspace');
 assert.ok(await p.evaluate(()=>calls.at(-1)[0]==='intervention-end'));
 await p.evaluate(()=>{window.admin=false;return render()});
 assert.ok(await field.isEnabled());
 assert.equal(await p.locator('#sbaGate').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: locked admin, confirmation, cancellation, zero save, finish, refresh, scope, expiry, draft recovery, navigation, teacher entry');
}finally{await b.close()}
