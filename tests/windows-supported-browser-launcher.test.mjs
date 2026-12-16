import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const lib=fs.readFileSync("native/windows/src-tauri/src/lib.rs","utf8");
const main=fs.readFileSync("native/windows/src-tauri/src/main.rs","utf8");
const docs=fs.readFileSync("native/windows/README.md","utf8");
const site=fs.readFileSync("public-site/index.html","utf8");
const pub=fs.readFileSync(".github/workflows/publish-public-installers.yml","utf8");
const staging=fs.readFileSync("scripts/stage-native-downloads.sh","utf8");

test("new Windows native preview starts WebView2 directly, with Chrome/Edge available only as isolated recovery",()=>{
  const embed=main.indexOf("edusentia_enterprise_neon_lib::run()");
  assert.ok(embed>0);
  assert.doesNotMatch(main,/if edusentia_enterprise_neon_lib::launch_supported_windows_client\(\)/);
  assert.match(lib,/if launch_supported_windows_client\(\) \{ return Ok\(\(\)\); \}/);
  assert.match(lib,/pub fn launch_supported_windows_client\(\) -> bool/);
  assert.match(lib,/OFFICIAL_BROWSER_WORKSPACE: &str = "https:\/\/app\.edusentia\.com\/"/);
  assert.match(lib,/\.arg\(format!\("--app=\{OFFICIAL_BROWSER_WORKSPACE\}"\)\)/);
  assert.match(lib,/Command::new\(&browser\)/);
  assert.match(lib,/\.arg\(format!\("--user-data-dir=\{\}", profile\.display\(\)\)\)/);
  assert.match(lib,/fn isolated_browser_profile_dir\(/);
  assert.match(lib,/IsolatedBrowserProfiles/);
  assert.match(lib,/if std::fs::create_dir_all\(&profile\)\.is_err\(\)/);
  assert.doesNotMatch(lib,/tauri_plugin_opener::open_url\(OFFICIAL_BROWSER_WORKSPACE, None::<&str>\)/);
  assert.match(lib,/if launch_supported_windows_client\(\) \{ return Ok\(\(\)\); \}/);
  assert.match(lib,/Google"\)\.join\("Chrome"/);
  assert.match(lib,/Microsoft"\)\.join\("Edge"/);
  assert.doesNotMatch(main.replace(/\/\/[^\n]*/g,""),/password|turnstileToken|session|cookie|authCode/i);
  assert.doesNotMatch(lib,/Command::new\("cmd"|Command::new\("powershell"/);
  assert.doesNotMatch(lib,/--ignore-certificate-errors|--disable-web-security|--no-sandbox|--disable-features=Turnstile/);
});

test("Windows release retains a genuine checksum-verified installer while download cards stay concise",()=>{
  assert.match(pub,/Compile Windows EXE installer/);
  assert.match(pub,/Stage and checksum Windows EXE/);
  assert.match(staging,/sha256sum --check/);
  assert.doesNotMatch(site,/Windows EXE · Browser-backed desktop setup/);
  assert.match(site,/responsive Edusentia native Windows application/);
  assert.match(site,/Download Windows MSI/);
  assert.doesNotMatch(site,/Download previous Windows EXE v7\.5\.14/);
  assert.doesNotMatch(site,/Windows SmartScreen may display an unverified publisher warning/);
  assert.doesNotMatch(site,/Signed with Edusentia's permanent Android release certificate/);
  assert.match(docs,/Native WebView2 preview/);
  assert.match(lib,/fn refresh_native_zoom\(window: &tauri::WebviewWindow\)/);
  assert.match(lib,/WindowEvent::Resized/);
  assert.match(lib,/WindowEvent::ScaleFactorChanged/);
  assert.match(lib,/edusentia_native_download_failed/);
  assert.doesNotMatch(lib,/webview_download_failed url=/);
});

test("Owner-confirmed mailbox is published without claiming independent delivery verification",()=>{
  assert.match(site,/href="mailto:info@edusentia.com"/);
  assert.doesNotMatch(site,/Business email setup is in progress/);
  assert.match(site,/https:\/\/wa\.me\/233240240898/);
});

test("every Windows school and role uses a dedicated persistent EXE cookie jar, not the default browser's",()=>{
  // This is intentionally a browser-profile fix: authn.sessions already stores
  // independent token hashes for users, roles and tenants. Shared cookies were
  // caused by Chromium's --app mode without --user-data-dir.
  assert.match(lib,/\.join\("Nana K IT Solutions Consult"\)/);
  assert.match(lib,/\.join\("Edusentia Enterprise Neon Edition"\)/);
  assert.match(lib,/\.join\("IsolatedBrowserProfiles"\)/);
  assert.match(lib,/\.join\(engine\)/);
  assert.match(lib,/if !local_app_data\.is_absolute\(\) \{ return None; \}/);
  assert.match(lib,/if !browser\.is_file\(\) \{ continue; \}/);
  assert.match(lib,/let Some\(profile\) = isolated_browser_profile_dir\(&local_app_data, engine\)/);
  assert.match(lib,/\.arg\("--no-first-run"\)/);
  assert.match(lib,/\.arg\("--no-default-browser-check"\)/);
  assert.match(lib,/--app=\{OFFICIAL_BROWSER_WORKSPACE\}/);
  assert.match(lib,/eprintln!\("edusentia_isolated_supported_browser_unavailable"\)/);
  assert.match(main,/edusentia_enterprise_neon_lib::run\(\)/);
  assert.doesNotMatch(lib,/\.arg\("--incognito"\)|--disable-web-security|--ignore-certificate-errors|--no-sandbox/);
  assert.doesNotMatch(lib,/\.arg\(format!\("--profile-directory/);
  assert.doesNotMatch(lib,/std::env::temp_dir\(\)\.join\("Edusentia/);
});

test("Windows EXE and system-admin web use separate cookie stores without changing the backend cookie contract",()=>{
  const auth=fs.readFileSync("worker/src/auth.ts","utf8");
  const routes=fs.readFileSync("worker/src/routes.ts","utf8");
  assert.match(auth,/const COOKIE_DEFAULT="__Host-edusentia_session"/);
  assert.match(auth,/insert into authn\.sessions\(id,user_id,tenant_id,token_hash,role,assurance_level,expires_at\)/);
  assert.match(auth,/where s\.token_hash=\$\{hash\} and s\.revoked_at is null/);
  assert.match(routes,/r\.headers\.append\("set-cookie",setCookie\(env,result\.token\)\)/);
  assert.match(lib,/--user-data-dir/);
});
