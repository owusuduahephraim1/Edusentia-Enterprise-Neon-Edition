import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch({headless:true});
try {
const p=await b.newPage();
p.on("pageerror",e=>console.error(e));
await p.setContent('<div id="content"></div><div id="sbaMessage"></div>');
await p.evaluate(()=>{
 window.admin=true;window.blocked=true;window.posts=0;
 window.EdusentiaConfirm=async()=>true;
 window.EdusentiaParity={api:()=>({request:async(path,o)=>{
 if(o?.method==="POST"){if(o.body.term_id!=="term"||o.body.expected_snapshot!=="token")throw Error("Wrong scope");window.posts++;return {result:{released:2}}}
 return {result:{classes:2,learners:2,published:window.posts?2:0,ready:!window.blocked&&!window.posts,writable:true,blocked:window.blocked?1:0,issues:window.blocked?[{class_name:'Basic 1',subject_name:'Math',class_teacher:'Test teacher',teacher:'Subject Teacher',issue:'Incomplete marks',affected:1}]:[],snapshot:'token'}};
 }}),registerView:x=>{if(x.id==='reports')window.render=x.render},byId:id=>document.getElementById(id),role:()=>window.admin?'system_admin':'class_teacher',currentRole:()=>window.EdusentiaParity.role(),isSystemAdmin:()=>window.admin,esc:String,loading:String,pageError:String,empty:String,certified:async()=>({rows:[]}),academicConfig:async()=>({terms:[{id:'term',name:'Term 1',is_active:true}]}),friendly:String};
});
await p.addScriptTag({path:'frontend/parity-reports.js'});
await p.evaluate(()=>render());
assert.match(await p.innerText('#schoolReadiness'),/Subject Teacher/);
assert.ok(await p.isDisabled('[data-release]'));
await p.evaluate(()=>window.blocked=false);
await p.click('[data-recheck]',{timeout:2000});
await p.click('[data-release]',{timeout:2000});
assert.match(await p.innerText('#schoolReadiness'),/2 reports published/);
assert.equal(await p.evaluate(()=>posts),1);
await p.evaluate(()=>{window.admin=false;return render()});
assert.equal(await p.locator('#schoolReadiness').count(),0);
await p.addScriptTag({content:readFileSync("frontend/sba-scores.js","utf8").split("  const setContent=")[0]+" window.notify=notify;})();"});
await p.evaluate(()=>notify('Saved','success'));
await p.waitForTimeout(3700);
assert.equal(await p.isVisible('#sbaMessage'),false);
await p.evaluate(()=>{notify('Saved','success');notify('Failed','error')});
await p.waitForTimeout(3700);
assert.equal(await p.innerText('#sbaMessage'),'Failed');
assert.ok(await p.isVisible('#sbaMessage'));
console.log('PASS: teacher isolation, readiness, blockers, refresh, confirmed payload, totals, success fade and retained error')
} finally {await b.close()}