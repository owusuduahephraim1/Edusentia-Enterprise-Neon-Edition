const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
const b=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:["--no-sandbox"]})
try{
for(const role of ['system_admin','principal','accountant','class_teacher','subject_teacher','student']){
 const p=await b.newPage({viewport:{width:390,height:844}});p.setDefaultTimeout(3000);
 await p.route('**/*',r=>r.fulfill({body:'<main></main>',contentType:'text/html'}))
 p.on("pageerror",e=>console.log(e.message))
 await p.goto('https://preview.invalid/')
 await p.evaluate(role=>{
 window.EdusentiaShell={escapeHtml:String,role:()=>role,state:{boot:{tenant:{id:'demo'}},session:{user:{id:'user'}}}}
 window.EDS_MASTER_CONFIG={apiBaseUrl:'https://test.invalid'}
 window.calls=[];window.allowed=false;let registered=false;
 window.EdusentiaAndroidPush={postMessage(s){const {id,type}=JSON.parse(s);this.onmessage({data:JSON.stringify({id,status:allowed?'ok':'denied',token:'synthetic',deviceId:'demo'})})}}
 window.fetch=async(url,{method,body})=>{calls.push([method,body]);if(method==='POST'&&window.deny)return Response.json({error:{code:window.deny}},{status:403});if(method==='PUT'&&window.failPut)return new Response('{}',{status:500});if(method==='POST')registered=true;if(method==='DELETE')registered=false;
 return new Response(JSON.stringify({enabled:true,deliveryEnabled:true,registered,registeredDeviceCount:Number(registered),updated:1}))}
 },role)
 for(const name of ['guardian-workspace','native-smart-push-optin'])await p.addScriptTag({path:'frontend/'+name+'.js'})
 await p.evaluate(()=>window.EdusentiaSchoolInbox(document.querySelector('main'),[],0,0,()=>true))
 await p.getByText('Preferences',{exact:true}).click()
 const phone=p.locator('input[name=phone]'),form=p.locator('form')
 await phone.waitFor({state:'attached'})
 if(role==='student'){assert(await phone.isDisabled());console.log('PASS student excluded');continue}
 assert(await phone.isEnabled())
 if(!role.includes('teacher')){
   for(const [code,pattern] of [['forbidden',/server denied/],['mfa_required',/Verify MFA/]]){
    await p.evaluate(v=>{window.allowed=true;window.deny=v},code)
    await phone.evaluate(e=>e.click())
    await form.evaluate(e=>e.requestSubmit())
    await p.waitForFunction(()=>!document.querySelector('[type=submit]').disabled)
    assert.match(await form.locator('[role=status]').innerText(),pattern)
    assert(!(await phone.isChecked()))
    assert.deepEqual(await p.evaluate(()=>calls.splice(1).map(x=>x[0])),['POST','GET'])
   }
   await p.evaluate(()=>{window.deny=null;window.allowed=true;window.failPut=true})
   await phone.evaluate(e=>e.click())
   await form.evaluate(e=>e.requestSubmit())
   await p.waitForFunction(()=>!document.querySelector('[type=submit]').disabled)
   assert(!(await phone.isChecked()))
   assert.deepEqual(await p.evaluate(()=>calls.splice(1).map(x=>x[0])),['POST','PUT','DELETE','GET'])
   await p.evaluate(()=>window.failPut=false)
 }
 let callsSoFar=0;
 for(const permitted of [false,true,true]){
 await p.evaluate(v=>window.allowed=v,permitted)
 await phone.evaluate(e=>e.click())
 await form.evaluate(e=>e.requestSubmit())
 await p.waitForFunction(()=>!document.querySelector('[type=submit]').disabled)
 if(!permitted)assert.match(await form.locator('[role=status]').innerText(),/Allow notifications in Android settings/)
 assert.equal(await phone.isChecked(),permitted&&callsSoFar++===0)
 }
 const calls=await p.evaluate(()=>window.calls)
 console.log(role,calls.map(x=>x[0]),await form.locator('[role=status]').innerText())
 assert.deepEqual(calls.map(x=>x[0]),['GET','GET','POST','PUT','GET','DELETE','GET'])
 assert.equal(JSON.parse(calls[3][1]).categories?.length,role.includes('teacher')?undefined:7)
 await p.close()
}
}finally{await b.close()}
})()
