import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';

// All student rows are synthetic. No school session, credentials or writes.
const root=path.resolve('frontend');
const asset='student-directory-viewport-scroll-v1.css';
const studentJS=readFileSync(path.join(root,'parity-students.js'),'utf8');
assert.match(studentJS,/class="table-wrap eds-student-directory-scroll"/);
const createRows=()=>Array.from({length:42},(_,i)=>'<tr><td>QA Synthetic Student '+(i+1)+'</td><td>QA-STU-'+String(i+1).padStart(3,'0')+'</td><td>Basic 3</td><td>2026/2027</td><td>—</td><td>Active</td><td><button>View</button></td></tr>').join('');
const fixture='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
  '<link rel="stylesheet" href="/asset/r40-v9.css"><link rel="stylesheet" href="/asset/'+asset+'">'+
  '<style>body{margin:0;background:#f2f6fb;font:14px system-ui;color:#123456}.workspace{margin-left:290px;min-width:0}'+
  '.banner{height:78px;background:#153c78}.topbar{height:82px;background:#fff}#content{padding:24px 28px}'+
  '.panel{background:white;border:1px solid #dae5f0;border-radius:14px;overflow:hidden}.toolbar{padding:18px 20px;height:48px}'+
  '.tenant-list-toolbar{min-height:34px;border-bottom:1px solid #eee}.table-wrap{overflow:auto}'+
  '#content .tenant-scroll-region{max-height:clamp(300px,42dvh,420px)!important}'+
  'table{border-collapse:collapse;min-width:100%;width:100%}tr{height:54px}td,th{white-space:nowrap;padding:10px 12px;border-bottom:1px solid #e9eff5;text-align:left}'+
  '@media(max-width:820px){.workspace{margin-left:0}.toolbar{height:115px}}</style></head><body class="eds-enterprise-ui">'+
  '<div class="workspace"><div class="banner"></div><div class="topbar"></div><main id="content"><section class="panel">'+
  '<div class="toolbar">Search students and filters</div><div class="tenant-list-toolbar"><button id="expand" aria-expanded="false">Expand list</button></div>'+
  '<div id="studentCertifiedResults"><div class="table-wrap tenant-scroll-region eds-student-directory-scroll" tabindex="0" aria-label="Student directory, scroll to view additional students">'+
  '<table><thead><tr><th>Student</th><th>Admission no.</th><th>Class</th><th>Academic year</th><th>Roll no.</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+createRows()+'</tbody></table></div></div></section></main></div>'+
  '<script>document.querySelector("#expand").onclick=()=>{const list=document.querySelector(".eds-student-directory-scroll");const active=list.classList.toggle("tenant-scroll-region-expanded");document.querySelector("#expand").textContent=active?"Restore list":"Expand list";document.querySelector("#expand").setAttribute("aria-expanded",String(active));};</script></body></html>';
const server=http.createServer((req,res)=>{
  if(req.url==='/fixture'){res.writeHead(200,{'content-type':'text/html'});res.end(fixture);return;}
  if(req.url?.startsWith('/asset/')){const name=req.url.slice(7);if(!['r40-v9.css',asset].includes(name)){res.writeHead(404);res.end();return;}res.writeHead(200,{'content-type':'text/css'});res.end(readFileSync(path.join(root,name)));return;}
  res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({headless:true});
try{
  mkdirSync('artifacts/student-directory-viewport',{recursive:true});
  for(const [width,height] of [[1440,900],[1366,800],[1024,768],[820,900],[390,844],[320,640]]){
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    const errors=[];page.on('pageerror',err=>errors.push(String(err)));
    await page.goto('http://127.0.0.1:'+server.address().port+'/fixture',{waitUntil:'networkidle'});
    const list=page.locator('.eds-student-directory-scroll');
    const initial=await list.evaluate(el=>({height:el.clientHeight,scrollHeight:el.scrollHeight,top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,headCount:el.querySelectorAll('thead th').length}));
    assert.equal(initial.headCount,7);
    assert(initial.height>=279,'Directory must have useful list height at '+width);
    assert(initial.scrollHeight>initial.height,'Long directory must scroll internally at '+width);
    if(width>=1024){assert(initial.height>=390,'Desktop list must exceed old 420px limit: '+width);assert(Math.abs(height-initial.bottom)<110,'Directory should extend towards viewport footer: '+width);}
    await list.evaluate(el=>el.scrollTop=400);
    const heading=await list.locator('thead th').first().evaluate(el=>({sticky:getComputedStyle(el).position,top:el.getBoundingClientRect().top,regionTop:el.closest('.eds-student-directory-scroll').getBoundingClientRect().top}));
    assert.equal(heading.sticky,'sticky');
    assert(Math.abs(heading.top-heading.regionTop)<7,'Sticky heading stays visible at '+width);
    await page.locator('#expand').click();
    assert.equal(await page.locator('#expand').getAttribute('aria-expanded'),'true');
    const expanded=await list.evaluate(el=>({height:el.clientHeight,natural:el.scrollHeight<=el.clientHeight+2}));
    assert(expanded.natural,'Expanded list grows naturally at '+width);
    assert(expanded.height>initial.height,'Expand list reveals more rows at '+width);
    await page.locator('#expand').click();
    assert.equal(await page.locator('#expand').getAttribute('aria-expanded'),'false');
    assert(Math.abs((await list.evaluate(el=>el.clientHeight))-initial.height)<=2);
    if(width===1440||width===390)await page.screenshot({path:'artifacts/student-directory-viewport/'+width+'.png',fullPage:false});
    assert.deepEqual(errors,[]);
    console.log('PASS Student Directory '+width+'x'+height+': default height '+initial.height+', sticky headings, scroll and expand/restore');
    await page.close();
  }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
