import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const app=fs.readFileSync("frontend/app.js","utf8");
const html=fs.readFileSync("frontend/index.html","utf8");
const sw=fs.readFileSync("frontend/service-worker.js","utf8");
const start=app.indexOf("  function currentLoginTurnstileToken(){");
const end=app.indexOf("  function showWindowsTurnstileRecovery(){",start);
assert.ok(start>=0&&end>start,"Live login token reader must be present");
const reader=app.slice(start,end);

function evaluate({widgetId="login-widget-3",stored="",response="VERIFIED_WIDGET_TOKEN",expired=false,fail=false,siteKey="site-key"}={}){
  const operations=[];
  const widget={
    isExpired(id){operations.push(["expired",id]);return expired;},
    getResponse(id){operations.push(["response",id]);if(fail)throw Error("WebView2 widget unavailable");return response;}
  };
  const scope={
    window:{turnstile:widget},turnstileToken:stored,
    turnstileWidgetId:widgetId,turnstileCallbackAt:0,
    byId:()=>null,turnstileSiteKey:siteKey
  };
  vm.runInNewContext(reader+";var selected=currentLoginTurnstileToken();",scope,{timeout:1000});
  return {selected:scope.selected,stored:scope.turnstileToken,operations};
}

test("Green Cloudflare widget token is recovered when Windows EXE callback missed it",()=>{
  const result=evaluate({stored:"",response:"VERIFIED_WIDGET_TOKEN"});
  assert.equal(result.selected,"VERIFIED_WIDGET_TOKEN");
  assert.equal(result.stored,"VERIFIED_WIDGET_TOKEN");
  assert.deepEqual(result.operations.map(([operation])=>operation),["expired","response"]);
  assert.ok(result.operations.every(([,id])=>id==="login-widget-3"));
});

test("An expired green challenge fails closed rather than using old callback token",()=>{
  const result=evaluate({stored:"PREVIOUS_TOKEN",expired:true});
  assert.equal(result.selected,"");
  assert.equal(result.stored,"");
  assert.equal(result.operations.length,1);
});

test("An empty widget response cannot be replaced by a stale success callback",()=>{
  const result=evaluate({stored:"PREVIOUS_TOKEN",response:""});
  assert.equal(result.selected,"");
  assert.equal(result.stored,"");
});

test("Failed response retrieval and missing widget never bypass verification",()=>{
  assert.equal(evaluate({stored:"STALE",fail:true}).selected,"");
  assert.equal(evaluate({stored:"STALE",widgetId:null}).selected,"");
  assert.equal(evaluate({stored:"STALE",siteKey:""}).selected,"");
  assert.equal(evaluate({response:"a".repeat(2049)}).selected,"");
});

test("Login guard requires a real token, offers explicit native recovery, and retains Siteverify",()=>{
  assert.match(app,/if\(turnstileSiteKey&&!currentLoginTurnstileToken\(\)\)/);
  assert.match(app,/if\(turnstileWidgetId==null\)renderTurnstile\(\);/);
  assert.match(app,/showWindowsTurnstileRecovery\(\);/);
  assert.match(app,/widget\.remove\(turnstileWidgetId\)/);
  assert.match(app,/api\(\)\.login\(fd\.get\("email"\),fd\.get\("password"\),tenantCode,turnstileToken\)/);
  assert.match(app,/"expired-callback":\(\)=>\{\s*turnstileToken=""/);
  assert.match(app,/action:platformMode\?"platform_login":"login"/);
  const routes=fs.readFileSync("worker/src/routes.ts","utf8");
  assert.match(routes,/await verifyTurnstile\(env,String\(body\.turnstileToken\|\|""\),request\)/);
  assert.match(html,/app\.js\?v=20261203-mobile-nav-v6-native-turnstile-20261211-v3-desktop/);
  assert.match(sw,/app\.js\?v=20261203-mobile-nav-v6-native-turnstile-20261211-v3-desktop/);
  assert.match(app,/nativeTurnstileOpenBrowser/);
});
