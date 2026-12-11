import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const app=fs.readFileSync("frontend/app.js","utf8");
const html=fs.readFileSync("frontend/index.html","utf8");
const sw=fs.readFileSync("frontend/service-worker.js","utf8");
const start=app.indexOf("  function currentLoginTurnstileToken(){");
const end=app.indexOf("  function showWindowsTurnstileRecovery(){",start);
assert.ok(start>0&&end>start,"active login response reader must exist");
const reader=app.slice(start,end);
const baseline=Date.now();

function evaluate({fields=["FORM_TOKEN"],api="",apiThrows=false,callback="",age=0,expired=false,expiredThrows=false,id="widget-5",turnstileMissing=false}={}){
  const calls=[];
  const widget={
    isExpired(id){calls.push("expiry:"+id);if(expiredThrows)throw Error("WebView method");return expired;},
    getResponse(id){calls.push("api:"+id);if(apiThrows)throw Error("WebView method");return api;}
  };
  const form={querySelectorAll(selector){
    assert.equal(selector,'input[name="cf-turnstile-response"]');
    return fields.map(value=>({value}));
  }};
  const scope={
    window:{turnstile:turnstileMissing?null:widget},
    turnstileWidgetId:id,turnstileSiteKey:"live-site-key",
    turnstileToken:callback,turnstileCallbackAt:callback?baseline-age:0,
    byId:key=>key==="loginForm"?form:null,Date:{now:()=>baseline},String
  };
  vm.runInNewContext(reader+";var selected=currentLoginTurnstileToken();",scope,{timeout:1000});
  return {selected:scope.selected,stored:scope.turnstileToken,callbackAt:scope.turnstileCallbackAt,calls};
}

test("Windows WebView2 login reads Cloudflare's real hidden response field after iframe success",()=>{
  const result=evaluate({fields:["CF_COMPLETED_TOKEN"],api:"",callback:""});
  assert.equal(result.selected,"CF_COMPLETED_TOKEN");
  assert.deepEqual(result.calls,["expiry:widget-5","api:widget-5"]);
});

test("Broken getResponse() and isExpired() do not discard a valid form response",()=>{
  assert.equal(evaluate({fields:["CF_RESPONSE"],apiThrows:true}).selected,"CF_RESPONSE");
  assert.equal(evaluate({fields:["CF_RESPONSE"],expiredThrows:true}).selected,"CF_RESPONSE");
});

test("A valid fresh success callback remains usable if getResponse becomes empty",()=>{
  assert.equal(evaluate({fields:[],api:"",callback:"JUST_COMPLETED",age:500}).selected,"JUST_COMPLETED");
  assert.equal(evaluate({fields:[],api:"",callback:"STALE_OLD",age:300000}).selected,"");
});

test("Expired, nonexistent and ambiguous tokens fail closed",()=>{
  assert.equal(evaluate({fields:["CF_RESPONSE"],expired:true}).selected,"");
  assert.equal(evaluate({fields:["A","B"]}).selected,"");
  assert.equal(evaluate({fields:["A".repeat(2049)]}).selected,"");
  assert.equal(evaluate({fields:["CF_RESPONSE"],id:null}).selected,"");
  assert.equal(evaluate({fields:["CF_RESPONSE"],turnstileMissing:true}).selected,"");
  assert.equal(evaluate({fields:[]}).selected,"");
});

test("Only the active login form can provide the fallback token and backend still requires Siteverify",()=>{
  assert.match(app,/byId\("loginForm"\)\?\.querySelectorAll\('input\[name="cf-turnstile-response"\]'\)/);
  assert.match(app,/if\(fields\?\.length===1\)fromForm=normalize/);
  assert.match(app,/if\(turnstileSiteKey&&!currentLoginTurnstileToken\(\)\)/);
  assert.match(app,/"response-field":true/);
  assert.match(app,/"unsupported-callback":/);
  assert.match(app,/"timeout-callback":/);
  assert.match(app,/callbackRecent=turnstileCallbackAt>0/);
  const worker=fs.readFileSync("worker/src/routes.ts","utf8");
  assert.match(worker,/await verifyTurnstile\(env,String\(body\.turnstileToken\|\|""\),request\)/);
  assert.doesNotThrow(()=>new Function(app));
});

test("Windows failure provides a safe browser sign-in link, without copying password, MFA or token",()=>{
  assert.match(app,/window\.__EDUSENTIA_WINDOWS_DESKTOP__!==true/);
  assert.match(app,/new URL\("https:\/\/app\.edusentia\.com\/"\)/);
  assert.match(app,/url\.searchParams\.set\("school",code\)/);
  assert.doesNotMatch(app,/url\.searchParams\.set\("(password|email|token|mfaCode)"/);
  assert.match(html,/id="nativeTurnstileRecovery" class="hidden/);
  assert.match(html,/id="nativeTurnstileRetry"/);
  assert.match(html,/id="nativeTurnstileCopy"/);
  assert.match(html,/id="nativeTurnstileBrowserUrl"/);
  assert.match(app,/nativeTurnstileCopyNotice/);
  assert.match(app,/widget\.remove\(turnstileWidgetId\)/);
  assert.match(app,/open_secure_browser_workspace/);
  assert.match(html,/id="nativeTurnstileOpenBrowser"/);
});

test("Live PWA and HTML reference the same versioned login repair",()=>{
  const revision="app.js?v=20261203-mobile-nav-v6-native-turnstile-20261211-v3-desktop";
  assert.ok(html.includes('src="'+revision+'"'));
  assert.ok(sw.includes('"./'+revision+'"'));
});
