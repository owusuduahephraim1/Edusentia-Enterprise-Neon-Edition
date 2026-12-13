import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read=p=>fs.readFileSync(p,"utf8");
const main=read("native/windows/src-tauri/src/main.rs");
const lib=read("native/windows/src-tauri/src/lib.rs");
const config=JSON.parse(read("native/windows/src-tauri/tauri.conf.json"));
const release=JSON.parse(read("native/windows/src-tauri/tauri.release.template.json"));

test("the new Windows preview restores the genuine responsive Tauri window first",()=>{
 assert.match(main,/edusentia_enterprise_neon_lib::run\(\)/);
 assert.doesNotMatch(main,/if edusentia_enterprise_neon_lib::launch_supported_windows_client\(\)/);
 assert.match(lib,/WebviewWindowBuilder::from_config\(app.handle\(\), config\)/);
 assert.match(lib,/configure_responsive_window\(&window\)/);
 assert.match(lib,/refresh_native_zoom\(&resized_window\)/);
 assert.match(lib,/WindowEvent::Resized/);
 assert.match(lib,/WindowEvent::ScaleFactorChanged/);
 assert.match(lib,/PREFERRED_DESKTOP_ZOOM: f64 = 0\.67/);
 assert.match(lib,/MIN_SAFE_ZOOM: f64 = 0\.55/);
 assert.match(lib,/window\.set_zoom\(workspace_zoom_factor\(width, height\)\)/);
});
test("the native WebView2 profile is persistent and isolated from ordinary Edge and Chrome cookies",()=>{
 for(const cfg of [config,release]){
  assert.equal(cfg.app.windows[0].dataDirectory,"NativeWebView2Session");
  assert.equal(cfg.app.windows[0].url,"https://app.edusentia.com/");
  assert.equal(cfg.app.windows[0].label,"main");
  assert.equal(cfg.app.windows[0].create,false);
  assert.equal(cfg.app.security.capabilities[0].local,false);
  assert.deepEqual(cfg.app.security.capabilities[0].remote.urls,["https://app.edusentia.com/*"]);
  assert.deepEqual(cfg.app.security.capabilities[0].permissions,
    ["allow-save-document","allow-open-messaging-link","allow-open-secure-browser-workspace"]);
 }
 assert.match(lib,/isolated_browser_profile_dir/);
 assert.match(lib,/--user-data-dir/);
 assert.match(lib,/IsolatedBrowserProfiles/);
 assert.match(lib,/if launch_supported_windows_client\(\) \{ return Ok\(\(\)\); \}/);
 assert.doesNotMatch(lib,/tauri_plugin_opener::open_url\(OFFICIAL_BROWSER_WORKSPACE/);
});
test("native usability preserves secure Save As, messaging and correct remote download behavior",()=>{
 assert.match(lib,/generate_handler!\[save_document, open_messaging_link, open_secure_browser_workspace\]/);
 assert.match(lib,/AsyncFileDialog::new\(\)/);
 assert.match(lib,/DownloadEvent::Requested \{ \.\. \} => true/);
 assert.match(lib,/DownloadEvent::Finished \{ success, \.\. \} =>/);
 assert.match(lib,/edusentia_native_download_failed/);
 assert.doesNotMatch(lib,/webview_download_failed url=/);
 assert.match(lib,/MAX_DOCUMENT_BYTES: usize = 64 \* 1024 \* 1024/);
 assert.match(lib,/valid_messaging_target/);
 assert.match(lib,/trusted_messaging_source/);
});
test("Cloudflare and MFA remain genuine and independent across windows",()=>{
 const login=read("frontend/app.js");
 const routes=read("worker/src/routes.ts");
 assert.match(login,/if\(turnstileSiteKey&&!currentLoginTurnstileToken\(\)\)/);
 assert.match(login,/await invoke\("open_secure_browser_workspace"\)/);
 assert.match(routes,/await verifyTurnstile\(env,String\(body.turnstileToken\|\|""\),request\)/);
 assert.match(login,/api\(\)\.completeMfa\(mfaChallenge,code\)/);
 assert.match(lib,/url\.host_str\(\) == Some\("app\.edusentia\.com"\)/);
 assert.doesNotMatch(main.replace(/\/\/[^\n]*/g,""),/cookie|password|token|mfaCode|sessionSecret|disable-web-security/);
});
test("build remains a private Windows-only preview until verified on a real computer",()=>{
 const wf=read(".github/workflows/windows-native-webview2-preview.yml");
 assert.match(wf,/pull_request:/);
 assert.match(wf,/runs-on: windows-latest/);
 assert.match(wf,/edusentia\.enterprise\.neon\.preview/);
 assert.match(wf,/cargo test --lib/);
 assert.match(wf,/npm run build/);
 assert.match(wf,/SHA256SUMS-NATIVE-PREVIEW/);
 assert.match(wf,/actions\/upload-artifact/);
 assert.doesNotMatch(wf,/gh release create|pages deploy|wrangler versions deploy|git push/);
});
