const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox']});
 try{
  for(const width of [390,1440]){
   const page=await browser.newPage({viewport:{width,height:900}});
   page.setDefaultTimeout(4000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main id="content"></main><div id="toastStack"></div><div id="modal"></div>'}));
   await page.goto('https://school.invalid/');
   await page.evaluate(()=>{
    window.current='system_admin';
    window.EdusentiaShell={state:{session:{user:{id:'admin'}},boot:{tenant:{}}}};
    const profiles=['class_teacher','subject_teacher','system_admin','accountant'].map((role,i)=>({id:['class','subject','admin','office'][i],role,full_name:'Example '+i,email:'test'+i+'@invalid.test',active:true,access:[]}));
    window.calls=[];window.confirmed=false;
    window.EdusentiaConfirm=async()=>confirmed;
    const api={guardianAccountRecords:async()=>({rows:[]}),adminUserManagement:async(action,{user_id:id})=>{
     calls.push([action,id]);
     if(id==='subject')throw Object.assign(Error('School history requires this account. Deactivate the login instead.'),{status:409});
     profiles.splice(profiles.findIndex(p=>p.id===id),1);return {ok:true,id,deleted:true};
    }};
    const byId=id=>document.getElementById(id);
    window.EdusentiaParity={registerView:v=>{if(v.id==='users')window.render=v.render},api:()=>api,role:()=>current,
     certified:async op=>op==='list_profiles_with_access'?{profiles,teacher_records:[{id:'staff',profile_id:'subject',full_name:'Example 1'}]}:[],
     byId,esc:v=>String(v??''),loading:String,formatDateTime:()=>'',empty:String,pageError:e=>{throw e},friendly:e=>e.message,
     openModal:(title,sub,body,foot)=>{byId('modal').innerHTML=body+foot},closeModal:()=>{byId('modal').innerHTML=''}};
   });
   for(const file of ['parity-enterprise-workspaces','tenant-user-credential-actions-v3','tenant-user-access-linkage-v4'])
    await page.addScriptTag({path:'frontend/'+file+'.js'});
   await page.evaluate(()=>render());
   await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
   await page.waitForTimeout(300);
   assert.equal(await page.getByText('Credentials',{exact:true}).count(),1);
   await page.click('#userCredentials');await page.waitForSelector('#credentialSearch');
   await page.fill('#credentialSearch','Example 1');
   assert.equal(await page.locator('[data-credential-reset]').count(),1);
   await page.click('#credentialClose');
   await page.evaluate(()=>{
    const b=document.createElement('button');b.id='edsCredentialsWorkspaceLauncherV3';
    b.onclick=()=>{throw Error('legacy handler')};document.querySelector('#userResults').before(b);b.click();b.remove();
   });
   await page.click('#credentialClose');
   assert.equal(await page.locator('[data-user-delete]').count(),2);
   await page.click('[data-user-delete=class]');assert.deepEqual(await page.evaluate(()=>calls),[]);
   await page.evaluate(()=>window.confirmed=true);
   await page.click('[data-user-delete=class]');await page.waitForSelector('[data-user-delete=class]',{state:'detached'});
   await page.click('[data-user-delete=subject]');await page.waitForSelector('#userForm');
   assert.equal(await page.isChecked('#userForm input[name=active]'),false);
   assert.deepEqual(await page.evaluate(()=>calls),[['delete','class'],['delete','subject']]);
   await page.evaluate(()=>{window.current='class_teacher';document.querySelector('#userCredentials').click()});
   assert.equal(await page.locator('#credentialSearch').count(),0);
   assert.deepEqual(errors,[]);console.log('PASS directory',width);
   await page.close();
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
