import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import JSZip from 'jszip';

const browser=await chromium.launch({headless:true});
try{
for(const width of [390,1440]){
const p=await browser.newPage({viewport:{width,height:900}});
p.setDefaultTimeout(3500);
p.on('pageerror',e=>console.log('pageerror',e.message));
await p.setContent('<main id="content"></main>');
for(const path of ['frontend/style.css','frontend/enterprise-design-system.css','frontend/archive-records.css'])await p.addStyleTag({path});
await p.addScriptTag({path:'node_modules/jszip/dist/jszip.min.js'});
await p.evaluate(()=>{
const sample={id:'r',sid:'s',kind:'Published',version:1,report:{teacher_comment:'Keep it up'},school:{school_name:'Example School'},details:{name:'Synthetic Learner',admission:'001',class:'Basic 3',level:3},results:[{subject_name:'English',total_score:80,grade:'A',components:[{name:'Project',raw_score:10,maximum_score:20}]}]};
const response={rows:[sample,{...sample,id:'r2',kind:'Final',details:{...sample.details,attendance:[['2026-01-02','present']]}}],check:{learners:1,days:70,gaps:1,reports:1,comments:1,heads:0,attendance:0,expected:1,complete:1,issues:[{cls:'Basic 3',teacher:'Class teacher',issue:'Attendance',n:1,learners:'Synthetic Learner'}]},documents:[]};
window.EdusentiaShell={state:{session:{},boot:{tenant:{name:'Example School'}}},role:()=>window.role||'system_admin',byId:id=>document.getElementById(id),escapeHtml:s=>s,registerView:v=>window.view=v,confirmAction:async()=>false,api:()=>({request:async(path,{body})=>({result:body.op==='terms'?[{id:'term',year:'2026/27',term:'Term 1',active:true,start:'2026-01-01',end:'2026-03-20'}]:body.op==='read'?response:body.op==='activity'?[]:true})})};
});
await p.addScriptTag({path:'frontend/parity-common.js'});
await p.addScriptTag({path:'frontend/archive-records.js'});
await p.evaluate(()=>view.render());
const el=key=>p.locator('[data-ar="'+key+'"]');
assert(await el('close').isDisabled());
const check=async()=>{const delta=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);assert(delta<2,'width '+width+' overflow '+delta)};
await check();
for(let i=1;i<=7;i++){
await el('tab'+i).click();await check();
if(i===1){
await el('view0').click();await p.getByText('Project 10/20').waitFor();
for(const key of ['pdf0','bulk','excel','csv']){
const report=key==='excel'||key==='csv';
if(report){await el('csv').click();await check()}
const button=report?p.locator('dialog[aria-label="Export report"] button[value="'+key+'"]'):el(key);
const [d]=await Promise.all([p.waitForEvent('download'),button.click()]);
const bytes=await fs.readFile(await d.path());
if(key==='csv')assert(bytes.toString().includes('English'));
else if(key==='excel'){
 assert.match(d.suggestedFilename(),/\.xlsx$/);
 const book=await JSZip.loadAsync(bytes),xml=await book.file('xl/worksheets/sheet1.xml').async('string');
 assert(xml.includes('English')&&xml.includes('EXAMPLE SCHOOL')&&xml.includes('autoFilter'));
}
else {let pdf=bytes;if(key==='bulk'){const zip=await JSZip.loadAsync(bytes);pdf=await Object.values(zip.files)[0].async('uint8array')}
assert(Buffer.from(pdf).toString('latin1').startsWith('%PDF-'));assert(Buffer.from(pdf).toString('latin1').includes('/Count 1'))}
}
}
}
await p.evaluate(()=>{window.role='principal';return view.render()});
assert.equal(await el('close').count(),0);
console.log('PASS',width);
}
}finally{await browser.close()}