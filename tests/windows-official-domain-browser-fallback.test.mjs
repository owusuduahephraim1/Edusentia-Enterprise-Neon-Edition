import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=path=>fs.readFileSync(path,"utf8");
const config=JSON.parse(read("native/windows/src-tauri/tauri.conf.json"));
const release=JSON.parse(read("native/windows/src-tauri/tauri.release.template.json"));
const code=read("native/windows/src-tauri/src/lib.rs");
const build=read("native/windows/src-tauri/build.rs");
const nativeAdapter=read("frontend/native-document-downloads.js");
const login=read("frontend/app.js");
const html=read("frontend/index.html");
const worker=read("worker/src/http.ts");
const browserUrl="https://app.edusentia.com/";

test("Windows app targets the same official HTTPS origin as verified browser sign-in",()=>{
  for(const cfg of [config,release]){
    assert.equal(cfg.app.windows[0].url,browserUrl);
    assert.deepEqual(cfg.app.security.capabilities[0].remote.urls,["https://app.edusentia.com/*"]);
    assert.deepEqual(cfg.app.security.capabilities[0].permissions,
      ["allow-save-document","allow-open-messaging-link","allow-open-secure-browser-workspace"]);
    assert.equal(cfg.app.security.capabilities[0].local,false);
    assert.deepEqual(cfg.app.security.capabilities[0].windows,["main"]);
    assert.equal(cfg.app.withGlobalTauri,true);
  }
  assert.match(worker,/isAllowedAppOrigin/);
  assert.match(read("native/windows/shell/index.html"),/https:\/\/app\.edusentia\.com\//);
});

test("Windows browser fallback uses an origin-scoped, argument-free native action, not session handoff",()=>{
  assert.match(code,/const OFFICIAL_BROWSER_WORKSPACE: &str = "https:\/\/app\.edusentia\.com\/";/);
  assert.match(code,/async fn open_secure_browser_workspace\(window: tauri::WebviewWindow\) -> Result<\(\), String>/);
  assert.match(code,/if !trusted_messaging_source\(&window\)/);
  assert.match(code,/if launch_supported_windows_client\(\) \{ return Ok\(\(\)\); \}/);
  assert.match(code,/--user-data-dir/);
  assert.doesNotMatch(code,/open_url\(OFFICIAL_BROWSER_WORKSPACE, None::<&str>\)/);
  assert.match(code,/The app will not open in a shared browser profile/);
  assert.match(code,/url.host_str\(\) == Some\("app\.edusentia\.com"\)/);
  assert.match(code,/window.label\(\) != "main"/);
  assert.match(code,/location\.origin === 'https:\/\/app\.edusentia\.com'/);
  assert.match(build,/open_secure_browser_workspace/);
  assert.match(code,/tauri::generate_handler!\[save_document, open_messaging_link, open_secure_browser_workspace\]/);
  assert.match(code,/Command::new\(&browser\)/);
  assert.doesNotMatch(code,/Command::new\("(?:cmd|powershell)(?:\.exe)?"\)|--disable-web-security|--ignore-certificate-errors/);
  assert.match(login,/await invoke\("open_secure_browser_workspace"\)/);
  assert.match(login,/does not sign the Windows EXE in/);
  assert.match(html,/id="nativeTurnstileOpenBrowser"/);
  assert.doesNotMatch(login,/invoke\("open_secure_browser_workspace",\s*\{/);
});

test("Android supports its legacy project path and the shared official app origin",()=>{
  assert.match(nativeAdapter,/const LEGACY_ANDROID_ORIGIN = "https:\/\/owusuduahephraim1\.github\.io"/);
  assert.match(nativeAdapter,/const OFFICIAL_APP_ORIGIN = "https:\/\/app\.edusentia\.com"/);
  assert.match(nativeAdapter,/const android = trusted &&/);
  assert.ok(nativeAdapter.includes("location.origin === LEGACY_ANDROID_ORIGIN && location.pathname.startsWith(LEGACY_ANDROID_PATH)"));
  assert.ok(nativeAdapter.includes("location.origin === OFFICIAL_APP_ORIGIN"));
  assert.match(nativeAdapter,/const windowsHost = trusted &&/);
  assert.match(nativeAdapter,/const trusted = legacy \|\| official/);
  assert.match(read("frontend/index.html"),/native-document-downloads\.js\?v=windows-messaging-v2-official-origin/);
  assert.match(read("frontend/platform-saas-admin.html"),/native-document-downloads\.js\?v=windows-messaging-v2-official-origin/);
});

test("Turnstile and MFA are never bypassed by the Windows recovery action",()=>{
  assert.match(login,/if\(turnstileSiteKey&&!currentLoginTurnstileToken\(\)\)/);
  assert.match(login,/turnstileToken\)/);
  assert.match(login,/byId\("nativeTurnstileOpenBrowser"\)\?\.addEventListener/);
  assert.match(login,/https:\/\/app\.edusentia\.com\//);
  assert.doesNotMatch(login,/url\.searchParams\.set\("(password|mfaCode|turnstileToken|email)"/);
  const routes=read("worker/src/routes.ts");
  assert.match(routes,/await verifyTurnstile\(env,String\(body\.turnstileToken\|\|""\),request\)/);
  assert.match(login,/beginMfa\(result,scope\)/);
  assert.match(login,/api\(\)\.completeMfa\(mfaChallenge,code\)/);
  assert.doesNotThrow(()=>new Function(login));
});
