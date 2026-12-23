import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const source=read("frontend/native-smart-push-optin.js");
const html=read("frontend/index.html");
const css=read("frontend/native-smart-push-optin.css");
const baseCss=read("frontend/style.css");

function fixture({role="class_teacher",bridgePresent=true,enabled=false,httpStatus=200}={}){
  let ready=()=>{},panel=null,posted=0;
  const calls=[],listeners={},bridgeListeners={};
  const state={session:role?{membership:{role}}:null};
  const status={textContent:""};
  const enable={hidden:true,disabled:false,listeners:{},addEventListener(name,cb){this.listeners[name]=cb;}};
  const disable={hidden:true,disabled:false,listeners:{},addEventListener(name,cb){this.listeners[name]=cb;}};
  const form={
    hidden:true,
    elements:{
      attendance:{checked:false},sba:{checked:false},
      quietStart:{value:"20:00"},quietEnd:{value:"06:00"}
    },
    listeners:{},addEventListener(name,cb){this.listeners[name]=cb;},
    querySelector:()=>({disabled:false})
  };
  const main={
    querySelector(sel){
      if(sel===".page-head h3")return {textContent:"Notifications"};
      return null;
    },
    insertBefore(el){panel=el;}
  };
  const document={
    getElementById(id){return id==="content"?main:id==="edusentiaPushPanel"?panel:null;},
    createElement(){
      return {
        innerHTML:"",
        querySelector(sel){
          return ({
            "#edusentiaPushStatus":status,
            "#edusentiaPushEnable":enable,
            "#edusentiaPushDisable":disable,
            "#edusentiaPushPreferences":form
          })[sel]||null;
        }
      };
    },
    addEventListener(name,cb){listeners[name]=cb;if(name==="DOMContentLoaded")ready=cb;}
  };
  const bridge={
    addEventListener(name,fn){bridgeListeners[name]=fn;},
    postMessage(body){
      posted++;
      const req=JSON.parse(body);
      if(req.type==="enable"){
        queueMicrotask(()=>bridgeListeners.message?.({data:JSON.stringify({
          id:req.id,status:"ok",token:"TEST_FCM_DEVICE_TOKEN_SAFE_FOR_UNIT_TESTS_ONLY",
          deviceId:"00000000-0000-4000-8000-000000000123"
        })}));
      }else{
        queueMicrotask(()=>bridgeListeners.message?.({data:JSON.stringify({
          id:req.id,status:req.type==="status"?"ok":"disabled"
        })}));
      }
    }
  };
  const context={
    window:{
      ...(bridgePresent?{EdusentiaAndroidPush:bridge}:{}),
      EDS_MASTER_CONFIG:{apiBaseUrl:"https://api.edusentia.com"},
      EdusentiaShell:{state}
    },
    document,MutationObserver:class{observe(){}},
    crypto:{randomUUID:()=> "e2f59e1b-587e-40ca-b2c2-584be21c1844"},
    fetch:async(url,opts)=>{
      calls.push({url,opts});
      const path=new URL(url).pathname;
      if(path==="/api/smart-push/preferences" && opts.method==="GET"){
        return {ok:httpStatus===200,status:httpStatus,
          json:async()=>httpStatus===200?{enabled,deliveryEnabled:false,registeredDeviceCount:0}:{}};
      }
      if(path==="/api/smart-push/device" && opts.method==="POST"){
        return {ok:true,status:200,json:async()=>({registered:true,deliveryEnabled:false})};
      }
      if(opts.method==="PUT")return {ok:true,json:async()=>({updated:1})};
      throw Error("Unexpected request to "+url);
    },
    console:{log(){},warn(){}},setTimeout,clearTimeout,queueMicrotask
  };
  vm.runInNewContext(source,context,{filename:"native-smart-push-optin.js"});
  return {
    context,calls,status,enable,disable,form,ready:()=>ready(),
    get panel(){return panel;},get nativePosts(){return posted;}
  };
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("the production frontend loads the consent UI without changing the Worker or native bundle",()=>{
  assert.equal((html.match(/native-smart-push-optin\.js\?v=20261214-mobile-readiness-ui-only/g)||[]).length,1);
  assert.ok(html.indexOf("config.js")<html.indexOf("native-smart-push-optin.js"));
  assert.ok(html.indexOf("app.js?v=")<html.indexOf("native-smart-push-optin.js"));
  assert.doesNotMatch(html,/FIREBASE_FCM_SERVICE_ACCOUNT_JSON|private_key/);
});
test("CSS enforces the hidden attribute for inoperative Android push buttons and form on the production design system",()=>{
  // Actual regression: Edusentia styles override the user-agent [hidden]
  // display rule by applying flex to .button and grid to .form-stack.
  assert.match(baseCss,/\.button,\.icon-button\s*\{[^}]*display:inline-flex/);
  assert.match(baseCss,/\.form-stack\s*\{\s*display:grid/);
  assert.equal((html.match(/native-smart-push-optin\.css\?v=20261214-hidden-controls-v1/g)||[]).length,1);
  assert.match(css,/#edusentiaPushPanel\s+\[hidden\]\s*\{\s*display:\s*none\s*!important\s*;/);
  assert.match(source,/id="edusentiaPushEnable" hidden/);
  assert.match(source,/id="edusentiaPushDisable" hidden/);
  assert.match(source,/id="edusentiaPushPreferences" class="form-stack" hidden/);
});
test("regular browser has no native bridge, so it neither requests API nor shows a push control",async()=>{
  const x=fixture({bridgePresent:false});x.ready();await tick();
  assert.equal(x.panel,null);assert.equal(x.calls.length,0);assert.equal(x.nativePosts,0);
});
test("a logged-out, student or school-admin account cannot mount the teacher push control",async()=>{
  for(const role of ["", "student", "school_admin"]){
    const x=fixture({role});x.ready();await tick();
    assert.equal(x.panel,null);assert.equal(x.calls.length,0);assert.equal(x.nativePosts,0);
  }
});
test("a production Worker returning 404 displays a truthful off-state without requesting Android permission",async()=>{
  const x=fixture({httpStatus:404});x.ready();await tick();
  assert.ok(x.panel);
  assert.match(x.status.textContent,/not yet enabled/i);
  assert.equal(x.enable.hidden,true);
  assert.equal(x.disable.hidden,true);
  assert.equal(x.form.hidden,true);
  assert.equal(x.calls.length,1);
  assert.equal(x.calls[0].opts.credentials,"include");
  assert.equal(x.calls[0].opts.method,"GET");
  assert.equal(x.nativePosts,0);
});
test("backend disabled never obtains FCM token even on a signed Android handset",async()=>{
  const x=fixture({enabled:false});x.ready();await tick();
  assert.match(x.status.textContent,/not yet enabled/i);
  assert.equal(x.enable.hidden,true);
  assert.equal(x.disable.hidden,true);
  assert.equal(x.form.hidden,true);
  assert.equal(x.nativePosts,0);
  assert.equal(x.calls.length,1);
});
test("an enabled school still cannot enroll a device until an explicit teacher click",async()=>{
  const x=fixture({enabled:true});x.ready();await tick();
  assert.ok(x.panel);assert.equal(x.enable.hidden,false);
  assert.equal(x.nativePosts,0);
  assert.equal(x.calls.length,1);
  await x.enable.listeners.click();
  await tick();await tick();
  assert.equal(x.nativePosts,2); // native enable followed by protected token confirm
  assert.equal(x.calls.length,2);
  assert.equal(x.calls[1].opts.method,"POST");
  assert.equal(x.calls[1].opts.credentials,"include");
  assert.equal(x.calls[1].url,"https://api.edusentia.com/api/smart-push/device");
  const body=JSON.parse(x.calls[1].opts.body);
  assert.equal(body.consent,true);
  assert.equal(body.token,"TEST_FCM_DEVICE_TOKEN_SAFE_FOR_UNIT_TESTS_ONLY");
  assert.equal(x.disable.hidden,false);
});
test("school delivery preserves teacher flags and quiet hours, stale and disabled sessions cannot register",async()=>{
 const x=fixture({enabled:true}),phone=x.context.window.EdusentiaSmartPushUI.familyPhone;
 const prefs=await phone.read(()=>true);
 await phone.save(prefs,true,"21:12","05:30",()=>false);
 await phone.save({...prefs,enabled:false},true,"21:12","05:30",()=>true);
 assert.equal(x.calls.length,1);assert.equal(x.nativePosts,0);
 await phone.save(prefs,true,"21:12","05:30",()=>true,{attendance:true,sba:false});
 assert.deepEqual(x.calls.map(c=>c.opts.method),["GET","POST","PUT"]);
 assert.deepEqual(JSON.parse(x.calls.at(-1).opts.body),{attendance:true,sba:false,quietStart:"21:12",quietEnd:"05:30"});
});
test("family delivery does not enable teacher alerts",async()=>{
 const x=fixture({role:"parent_guardian",enabled:true}),phone=x.context.window.EdusentiaSmartPushUI.familyPhone;
 await phone.save({enabled:true,registeredDeviceCount:1},true,"20:00","06:00",()=>true);
 assert.deepEqual(JSON.parse(x.calls[0].opts.body),{attendance:false,sba:false,quietStart:"20:00",quietEnd:"06:00"});
});
