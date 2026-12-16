import {chromium} from "playwright";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const browser=await chromium.launch();
try{
for(const [width,height,windows=false] of [[1366,768],[1920,1080],[360,720],[390,844],[768,1024],[1920,990,true],[1366,768,true],[1024,680,true]]){
 const page=await browser.newPage({viewport:{width,height}});
 await page.setContent('<body class="eds-enterprise-ui"><main id="content"></main></body>');
 for(const [,url] of readFileSync('frontend/index.html','utf8').matchAll(/href="([^"?]+\.css)/g))if(!url.includes(':'))await page.addStyleTag({path:'frontend/'+url});
 for(const file of ['canonical-report-card-v1','report-card-workspace-menu-v9'])await page.addScriptTag({path:'frontend/'+file+'.js'});
 const flags=await page.evaluate(windows=>{
 window.__EDUSENTIA_WINDOWS_DESKTOP__=windows;
 const a=window.EdusentiaCanonicalA4,menu=window.EdusentiaReportWorkspaceMenu,dialog=menu.ensure();
 menu.open(dialog);
 const box=document.getElementById("reportWorkspace");
 const cards=Array.from({length:12},(_,i)=>'<article class="eds-report-subject-card"><h5>Subject '+i+'</h5><div class="eds-report-component-grid">'+('<label>TEST <input disabled value="15"></label>'.repeat(5))+'</div></article>').join('');
 box.innerHTML='<div class="panel-header"><div class="cell-main">Student</div><div class="page-actions"><button class="button">Refresh</button><button class="button">Print / Save PDF</button></div></div><div class="panel-body"><form id="reportEditorForm"><div class="form-grid"></div><div class="section-title">Results</div><div class="panel pad">SBA</div><div class="table-wrap eds-report-subjects-list">'+cards+'</div><div class="page-actions">'+['Save report','Submit for Principal approval','Publish directly (no approval)','Delete draft'].map(x=>'<button class="button">'+x+'</button>').join('')+'</div></form></div>';
 menu.enhance(box,{student:{full_name:"Synthetic Test",class_name:"Basic 3"}});
 menu.activeTab(dialog,"subjects");
 return [{result_id:"r",has_score_entry:false,components:[{raw_score:0}]},{result_id:"r",components:[{raw_score:0}]},{result_id:"r",components:[]},{result_id:null,components:[{raw_score:0}]}].map(a.recorded);
 },windows);
 assert.deepEqual(flags,[false,true,false,false]);
 const pane=page.locator('[data-report-pane="subjects"]');
 await pane.hover();await page.mouse.wheel(0,12000);
 await page.waitForFunction(()=>document.querySelector('[data-report-pane="subjects"]').scrollTop>0,null,{timeout:3000});
 const shape=await pane.evaluate(e=>({h:e.clientHeight,last:e.querySelector('article:last-child').getBoundingClientRect().bottom,bottom:e.getBoundingClientRect().bottom,overflow:e.scrollWidth-e.clientWidth,footer:document.querySelector('.eds-report-actions-footer').getBoundingClientRect().bottom}));
 console.log(width,shape);
 assert(shape.h>height*.41&&shape.last<=shape.bottom+2&&shape.overflow<3&&shape.footer<=height+1);
 if(windows){
   await pane.focus();
   await page.keyboard.press("Home");
   assert.equal(await pane.evaluate(e=>e.scrollTop),0);
   await page.getByRole("button",{name:/Page down/}).click();
   assert(await pane.evaluate(e=>e.scrollTop>0));
   await pane.focus();
   await page.keyboard.press("End");
   assert(await pane.evaluate(e=>e.scrollHeight-e.scrollTop<=e.clientHeight+1));
 }
 await page.close();
}
}finally{await browser.close()}