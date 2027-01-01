// Offline synthetic demo only. See docs/executive-colour-v2-qa.md.
function contrast(){
const out={},roots=[document.querySelector('#content,#paContent')||document.body];
const nums=s=>(s.match(/[\d.]+/g)||[]).map(Number);
function lum(rgb){return rgb.slice(0,3).reduce((s,c,i)=>s+[.2126,.7152,.0722][i]*(c>10?((c/255+.055)/1.055)**2.4:c/3294.6),0)}
for(const root of roots)for(const el of root.querySelectorAll('*')){
if(el.shadowRoot)roots.push(el.shadowRoot);
if(!el.offsetWidth||!el.offsetHeight||!Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim())||el.closest('svg,script,style'))continue;
let bg,el2=el,css=getComputedStyle(el);
if(css.visibility!=='visible')continue;
while(el2){let c=getComputedStyle(el2);if(c.backgroundImage!=='none'||c.opacity!=='1')break;
let a=nums(c.backgroundColor);
if(a.length===3||a[3]===1){bg=a;break}if(a[3]!==0)break;
el2=el2.parentElement||el2.getRootNode().host;}
let fg=nums(css.color);if(!bg||fg.length!==3)continue;
const [l,h]=[lum(bg),lum(fg)].sort((a,b)=>a-b),ratio=(h+.05)/(l+.05);
const large=parseFloat(css.fontSize)>=(parseFloat(css.fontWeight)>=700?18.67:24);
const k=[el.tagName,el.className,el.parentElement?.className,fg.join(','),bg.join(','),large].join('|');
out[k]=[+(ratio.toFixed(3)),ratio>=(large?3:4.5),(out[k]?.[2]||0)+1];
}
return out}
const {chromium}=require("playwright"),fs=require("fs"),dir=process.argv[3],html=fs.readFileSync(process.argv[2],'utf8');
if (!html.includes('EdusentiaShell')) throw Error('Expected a generated demo');
fs.mkdirSync(dir);
const cases=[['system_admin','private-basic','students'],['principal','public-shs','reports'],['class_teacher','public-basic','reports'],['subject_teacher','private-shs','sba_scores'],['accountant','private-basic','dashboard'],['parent_guardian','public-basic','family_results'],['student','private-shs','learner_results']];
async function check(b,[role,school,target],width){
const page=await b.newPage({viewport:{width,height:width===768?1024:900},serviceWorkers:'block',reducedMotion:'reduce'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
await page.route('**/*',r=>r.request().resourceType()==='document'?r.fulfill({contentType:"text/html",body:html}):r.abort());
try{
await page.goto('https://preview.invalid/demo/?school='+school+'#'+role);
await page.waitForFunction(r=>window.EdusentiaShell?.role()===r&&document.querySelector('#syncLabel')?.textContent==='Demo',role);
await page.waitForTimeout(450);
const views=await page.evaluate(()=>[...document.querySelectorAll('#mainNav button')].map(e=>e.dataset.view||e.dataset.edusentiaExternalView).filter(Boolean));
console.log(role,width,views.join(','));
const marks={};
for(const v of new Set(['dashboard',target,...(width===1440?views:[])])){
 if(v!=='dashboard')await page.evaluate(async v=>{await Promise.race([window.EdusentiaShell.navigate(v),new Promise(r=>setTimeout(r,2500))]);},v);
 await page.waitForTimeout(v===target||v==='dashboard'?1350:720);
 const name=dir+'/'+role+'-'+width+'-'+v.replace(/[^a-z0-9_-]/gi,'_');
 marks[v]=await page.evaluate(()=>{
 const main=document.querySelector('#content');
 const geom=e=>[e.tagName,e.offsetWidth,e.offsetHeight,e.offsetLeft,e.offsetTop];
 return {view:EdusentiaShell.state.view,overflow:document.documentElement.scrollWidth-innerWidth,geom:[...main.querySelectorAll('section,article,table,button,input,select,h1,h2,h3,h4,.panel,tr,th,td')].filter(e=>e.offsetWidth).map(geom),text:main.innerText.slice(0,105),fields:[...main.querySelectorAll('[data-edu]')].map(e=>e.dataset.edu),tables:[...main.querySelectorAll('table')].map(t=>t.querySelector('thead')?.textContent.slice(0,120)),colors:[...main.querySelectorAll('h2,h3,th,td,.status,.muted,[data-edu]')].filter(e=>e.offsetWidth).slice(0,300).map(e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor])}
 });
 marks[v].contrast=await page.evaluate(contrast);
 if(v===target||v==='dashboard'||width===1440){
 await page.screenshot({path:name+'.jpg',type:'jpeg',quality:87,animations:'disabled'});
 fs.writeFileSync(name+'.htm',await page.locator('#content').innerHTML());
 }
}
fs.writeFileSync(dir+'/'+role+'-'+width+'.json',JSON.stringify({marks,errors}));if(errors.length)process.exitCode=1; console.log('done',role,width,errors)
}finally{await page.close()}}
(async()=>{const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});try{const jobs=(process.env.W||'1440,390,768').split(',').map(Number).flatMap(w=>cases.map(c=>[c,w]));await Promise.all([1,2].map(async()=>{while(jobs.length){let j=jobs.shift();try{await check(b,...j)}catch(e){process.exitCode=1;console.error('FAIL',j,e.message)}}}))}finally{await b.close()}})()
