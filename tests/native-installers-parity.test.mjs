import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read=p=>fs.readFileSync(p,"utf8");
const URL="https://owusuduahephraim1.github.io/Edusentia-Enterprise-Neon-Edition/";
const WINDOWS_URL="https://app.edusentia.com/";

test("Neon Windows package stays separate from the Supabase native identity",()=>{
  const cargo=read("native/windows/src-tauri/Cargo.toml");
  const conf=read("native/windows/src-tauri/tauri.conf.json");
  const shell=read("native/windows/shell/index.html");
  assert.match(cargo,/name = "edusentia-enterprise-neon"/);
  assert.match(conf,/"identifier": "app\.edusentia\.enterprise\.neon"/);
  assert.ok(conf.includes(WINDOWS_URL));
  assert.ok(shell.includes(WINDOWS_URL));
  assert.match(conf,/"targets": \[\s*"msi",\s*"nsis"/);
});

test("Neon Android package is independently installable and targets only the Neon site",()=>{
  const gradle=read("native/android/app/build.gradle.kts");
  const manifest=read("native/android/app/src/main/AndroidManifest.xml");
  const main=read("native/android/app/src/main/java/app/edusentia/enterprise/neon/MainActivity.java");
  assert.match(gradle,/applicationId = "app\.edusentia\.enterprise\.neon"/);
  assert.match(gradle,/minSdk = 23/);
  assert.match(gradle,/targetSdk = 36/);
  assert.ok(main.includes(URL));
  assert.match(gradle,/com\.google\.android\.play:app-update:2\.1\.0/);
  assert.match(main,/AppUpdateManagerFactory\.create\(this\)/);
  assert.match(main,/AppUpdateType\.IMMEDIATE/);
  assert.match(manifest,/android:host="owusuduahephraim1\.github\.io"/);
  assert.match(manifest,/android:pathPrefix="\/Edusentia-Enterprise-Neon-Edition"/);
});

test("native installer workflow produces MSI EXE and an installable APK",()=>{
  const workflow=read(".github/workflows/native-installers.yml");
  assert.match(workflow,/Edusentia-Enterprise-Neon-Windows-x64\.msi/);
  assert.match(workflow,/Edusentia-Enterprise-Neon-Setup-x64\.exe/);
  assert.match(workflow,/Edusentia-Enterprise-Neon-Android\.apk/);
  assert.match(workflow,/assembleRelease/);
  assert.match(workflow,/assembleDebug/);
});


test("Windows signed release channel uses Tauri updater verification and the Edusentia update feed",()=>{
  const cargo=read("native/windows/src-tauri/Cargo.toml");
  const lib=read("native/windows/src-tauri/src/lib.rs");
  const template=read("native/windows/src-tauri/tauri.release.template.json");
  const release=read(".github/workflows/publish-native-release.yml");
  assert.match(cargo,/tauri-plugin-updater = "2"/);
  assert.match(lib,/EDUSENTIA_NEON_ENABLE_NATIVE_UPDATER/);
  assert.match(lib,/download_and_install/);
  const config=JSON.parse(template);
  assert.deepEqual(config.plugins.updater.endpoints,["https://edusentia.com/downloads/windows/latest.json"]);
  assert.equal(config.plugins.updater.pubkey,"__TAURI_UPDATER_PUBLIC_KEY__");
  const assignments=release.split(/\r?\n/).map(line=>line.trim()).filter(line=>/^\$url\s*=/i.test(line));
  assert.deepEqual(assignments, [
    '$url = "https://edusentia.com/downloads/windows/$env:NATIVE_VERSION/Edusentia-Enterprise-Neon-Setup-x64.exe"'
  ]);
  assert.match(template,/createUpdaterArtifacts/);
  assert.match(release,/EDUSENTIA_NEON_TAURI_SIGNING_PRIVATE_KEY/);
  assert.match(release,/latest\.json/);
});

test("signed native publication is gated by permanent Windows and Android signing identities",()=>{
  const release=read(".github/workflows/publish-native-release.yml");
  for(const secret of [
    "EDUSENTIA_NEON_TAURI_SIGNING_PRIVATE_KEY",
    "EDUSENTIA_NEON_TAURI_UPDATER_PUBLIC_KEY",
    "EDUSENTIA_NEON_ANDROID_KEYSTORE_BASE64",
    "EDUSENTIA_NEON_ANDROID_KEY_ALIAS"
  ]) assert.ok(release.includes(secret));
  assert.match(release,/assembleRelease :app:bundleRelease/);
  assert.match(release,/gh release create/);
});


test("permanent Android production build pins the release certificate and never falls back to debug signing",()=>{
  const workflow=read(".github/workflows/publish-signed-android.yml");
  assert.match(workflow,/EDUSENTIA_NEON_ANDROID_KEYSTORE_BASE64/);
  assert.match(workflow,/EDUSENTIA_NEON_ANDROID_KEYSTORE_PASSWORD/);
  assert.match(workflow,/EDUSENTIA_NEON_ANDROID_KEY_ALIAS/);
  assert.match(workflow,/EDUSENTIA_NEON_ANDROID_KEY_PASSWORD/);
  assert.match(workflow,/7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C/);
  assert.match(workflow,/assembleRelease :app:bundleRelease/);
  assert.match(workflow,/app\.edusentia\.enterprise\.neon/);
  assert.match(workflow,/Permanent-Signed\.apk/);
  assert.doesNotMatch(workflow,/assembleDebug/);
});
