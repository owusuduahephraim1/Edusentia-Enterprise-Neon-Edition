import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const native = fs.readFileSync("frontend/native-document-downloads.js","utf8");
const shell = fs.readFileSync("native/windows/src-tauri/src/lib.rs","utf8");
const build = fs.readFileSync("native/windows/src-tauri/build.rs","utf8");
const configs = [
  JSON.parse(fs.readFileSync("native/windows/src-tauri/tauri.conf.json","utf8")),
  JSON.parse(fs.readFileSync("native/windows/src-tauri/tauri.release.template.json","utf8"))
];

function environment({windows=true,invoke=async()=>undefined,origin="https://app.edusentia.com"}={}){
  const calls=[],alerts=[],handlers={};
  const window={
    __EDUSENTIA_WINDOWS_DESKTOP__:windows,
    __TAURI__:windows?{core:{invoke:(name,args)=>{calls.push({name,args});return invoke(name,args);}}}:undefined,
    alert:message=>alerts.push(message),
    open:(url)=>{calls.push({name:"browser-open",url});return null;},
    location:{href:""}
  };
  class Anchor {click(){}hasAttribute(){return false;}}
  const document={
    body:{appendChild(){}},createElement:()=>new Anchor(),
    addEventListener:(name,cb,capture)=>{handlers[name]={cb,capture};}
  };
  vm.runInNewContext(native,{window,document,
    location:{origin,pathname:"/"},
    Blob,Uint8Array,Promise,JSON,String,Date,Map,URL,HTMLAnchorElement:Anchor,
    setTimeout:()=>0,btoa:value=>Buffer.from(value,"binary").toString("base64")});
  return {bridge:window.EdusentiaExternalMessaging,window,calls,alerts,handlers};
}

test("Windows messaging bridge opens WhatsApp and encoded SMS with Tauri rather than a WebView2 popup",async()=>{
  const e=environment();
  const whatsapp="https://wa.me/233208282330?text=One%20time%20code";
  const sms="sms:%2B233208282330?body=One%20time%20code";
  const localSms="sms:0241397124?body=School%20reminder";
  assert.equal((await e.bridge.open(whatsapp)).opened,true);
  assert.equal((await e.bridge.open(sms)).opened,true);
  assert.equal((await e.bridge.open(localSms)).opened,true);
  assert.deepEqual(e.calls.map(c=>c.name),["open_messaging_link","open_messaging_link","open_messaging_link"]);
  assert.equal(e.calls[0].args.url,whatsapp);
  assert.equal(e.calls[1].args.url,sms);
  assert.equal(e.alerts.length,0);
});

test("Invalid messaging URLs cannot reach the native opener",async()=>{
  const e=environment();
  for(const candidate of [
    "javascript:alert(1)","file:///C:/Windows/system32/calc.exe",
    "https://wa.me.evil.example/233208282330?text=bad",
    "https://wa.me/233208282330?text=good&extra=bad",
    "sms:+233208282330?body=good&extra=bad",
    "https://wa.me/abc?text=invalid"
  ]) assert.equal((await e.bridge.open(candidate)).opened,false);
  assert.equal(e.calls.length,0);
});

test("Native dynamic anchor clicks are handled and prevented without creating a popup",async()=>{
  const e=environment();
  assert.equal(e.handlers.click.capture,true);
  let prevented=0,stopped=0;
  const anchor={href:"https://wa.me/233208282330?text=Approved"};
  e.handlers.click.cb({
    target:{closest:()=>anchor},
    preventDefault:()=>prevented++,
    stopPropagation:()=>stopped++
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(prevented,1);
  assert.equal(stopped,1);
  assert.equal(e.calls[0].name,"open_messaging_link");
});

test("Old Windows EXE and Windows without an SMS protocol handler get visible, safe errors",async()=>{
  const old=environment({invoke:undefined});
  // An old native build may still expose the WebView2 marker but not Tauri IPC.
  const noIpc=environment();
  noIpc.window.__TAURI__=undefined;
  const failure=environment({invoke:async()=>{throw new Error("no handler")}});
  const outcome=await failure.bridge.open("sms:+233208282330?body=Test");
  assert.equal(outcome.opened,false);
  assert.match(failure.alerts[0],/configure a compatible default SMS app/i);
  assert.ok(old.bridge.windowsHost);
  assert.equal(noIpc.bridge.windowsHost,true);
});

test("Ordinary browser usage retains synchronous user-gesture opening and is not intercepted",async()=>{
  const e=environment({windows:false});
  assert.equal(e.handlers.click,undefined);
  const result=await e.bridge.open("https://wa.me/233208282330?text=Approved");
  assert.equal(result.method,"browser");
  assert.equal(e.calls[0].name,"browser-open");
});

test("Untrusted remote pages cannot invoke the native messaging bridge",()=>{
  const e=environment({origin:"https://evil.example"});
  assert.equal(e.bridge.windowsHost,false);
  assert.equal(e.handlers.click,undefined);
});

test("Windows shell and authorized main window guard the OS opener without shell execution",()=>{
  assert.match(shell,/fn valid_messaging_target/);
  assert.match(shell,/fn trusted_messaging_source/);
  assert.match(shell,/fn open_messaging_link/);
  assert.match(shell,/\.plugin\(tauri_plugin_opener::init\(\)\)/);
  assert.match(shell,/\.on_new_window\(/);
  assert.match(shell,/\.on_navigation\(/);
  assert.match(shell,/Command::new\(&browser\)/);
  assert.doesNotMatch(shell,/Command::new\("(?:cmd|powershell)(?:\.exe)?"\)|--disable-web-security|--ignore-certificate-errors/);
  assert.match(build,/open_messaging_link/);
  for(const cfg of configs){
    assert.deepEqual(cfg.app.security.capabilities[0].permissions,["allow-save-document","allow-open-messaging-link","allow-open-secure-browser-workspace"]);
    assert.deepEqual(cfg.app.security.capabilities[0].remote.urls,
      ["https://app.edusentia.com/*"]);
  }
  const index=fs.readFileSync("frontend/index.html","utf8");
  const admin=fs.readFileSync("frontend/platform-saas-admin.html","utf8");
  assert.match(index,/native-document-downloads\.js\?v=windows-messaging-v2-official-origin/);
  assert.match(admin,/native-document-downloads\.js\?v=windows-messaging-v2-official-origin/);
  for(const file of [
    "frontend/tenant-user-credential-actions-v3.js",
    "frontend/tenant-accountant-student-roles-v2.js",
    "frontend/tenant-accountant-parent-follow-up-v1.js"
  ]) assert.match(fs.readFileSync(file,"utf8"),/EdusentiaExternalMessaging/);
});
