import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const lib=fs.readFileSync("native/windows/src-tauri/src/lib.rs","utf8");
const main=fs.readFileSync("native/windows/src-tauri/src/main.rs","utf8");
const docs=fs.readFileSync("native/windows/README.md","utf8");
const site=fs.readFileSync("public-site/index.html","utf8");
const pub=fs.readFileSync(".github/workflows/publish-public-installers.yml","utf8");
const staging=fs.readFileSync("scripts/stage-native-downloads.sh","utf8");

test("Windows executable launches a supported browser BEFORE constructing the failing embedded login",()=>{
  const open=main.indexOf("launch_supported_windows_client()");
  const embed=main.indexOf("edusentia_enterprise_neon_lib::run()");
  assert.ok(open>0&&embed>open);
  assert.match(lib,/pub fn launch_supported_windows_client\(\) -> bool/);
  assert.match(lib,/OFFICIAL_BROWSER_WORKSPACE: &str = "https:\/\/app\.edusentia\.com\/"/);
  assert.match(lib,/\.arg\(format!\("--app=\{OFFICIAL_BROWSER_WORKSPACE\}"\)\)/);
  assert.match(lib,/Command::new\(&browser\)/);
  assert.match(lib,/tauri_plugin_opener::open_url\(OFFICIAL_BROWSER_WORKSPACE, None::<&str>\)/);
  assert.match(lib,/Google"\)\.join\("Chrome"/);
  assert.match(lib,/Microsoft"\)\.join\("Edge"/);
  assert.doesNotMatch(main,/password|turnstileToken|session|cookie|authCode/i);
  assert.doesNotMatch(lib,/Command::new\("cmd"|Command::new\("powershell"/);
  assert.doesNotMatch(lib,/--ignore-certificate-errors|--disable-web-security|--no-sandbox|--disable-features=Turnstile/);
});

test("Windows release retains a genuine checksum-verified installer while download cards stay concise",()=>{
  assert.match(pub,/Compile Windows EXE installer/);
  assert.match(pub,/Stage and checksum Windows EXE/);
  assert.match(staging,/sha256sum --check/);
  assert.doesNotMatch(site,/Windows EXE · Browser-backed desktop setup/);
  assert.match(site,/Chrome or Edge app mode/);
  assert.doesNotMatch(site,/Windows SmartScreen may display an unverified publisher warning/);
  assert.doesNotMatch(site,/Signed with Edusentia's permanent Android release certificate/);
  assert.match(docs,/browser-backed/);
});

test("Owner-confirmed mailbox is published without claiming independent delivery verification",()=>{
  assert.match(site,/href="mailto:info@edusentia.com"/);
  assert.doesNotMatch(site,/Business email setup is in progress/);
  assert.match(site,/https:\/\/wa\.me\/233240240898/);
});
