import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read=f=>fs.readFileSync(f,"utf8");
const production=read(".github/workflows/publish-native-windows-760.yml");
const legacy=read(".github/workflows/publish-public-installers.yml");
const pages=read(".github/workflows/deploy-public-site.yml");
const staging=read("scripts/stage-native-downloads.sh");
const html=read("public-site/index.html");
const header=read("public-site/_headers");

test("native Windows publication starts only for owner main push or separately confirmed manual release, never PR",()=>{
 assert.match(production,/name: Publish Native Windows EXE and MSI v7\.6\.0 \(OWNER-PROTECTED\)/);
 assert.match(production,/workflow_dispatch:/);
 assert.match(production,/\n  push:\n/);
 assert.match(production,/- 'native\/windows\/\*\*'/);
 assert.match(production,/github\.event_name == 'push'/);
 assert.doesNotMatch(production,/\n  pull_request:\n/);
 assert.match(production,/github\.actor == 'owusuduahephraim1'/);
 assert.match(production,/github\.triggering_actor == github\.actor/);
 assert.match(production,/github\.ref == 'refs\/heads\/main'/);
 assert.match(production,/inputs\.confirmation == 'PUBLISH_EDUSENTIA_NATIVE_WINDOWS_760'/);
 assert.match(production,/environment:\s*\n\s*name: edusentia-public-site/);
 assert.match(production,/gh release create edusentia-native-v7\.6\.0/);
 assert.doesNotMatch(production,/wrangler deploy|neonctl|psql|cloudflare\/client\/v4/i);
});
test("official Windows build uses the already accepted source, not the preview identifier",()=>{
 assert.match(production,/5b8a7d439b1ad2a335774d2555bcdafea4d7db03/);
 assert.match(production,/app\.edusentia\.enterprise\.neon'/);
 assert.match(production,/NativeWebView2Session/);
 assert.match(production,/7\.6\.0/);
 assert.match(production,/cargo test --lib/);
 assert.match(production,/npm run build/);
 assert.match(production,/src-tauri\/target\/release\/bundle\/nsis/);
 assert.match(production,/src-tauri\/target\/release\/bundle\/msi/);
 assert.match(production,/SHA256SUMS-WINDOWS\.txt/);
 assert.match(production,/sha256sum --check SHA256SUMS-WINDOWS\.txt/);
 assert.match(production,/edusentia-native-windows-official-v760/);
 assert.doesNotMatch(production,/app\.edusentia\.enterprise\.neon\.preview'/);
});
test("Android APK and updater remain exactly the already published signed v7.5.14 bytes",()=>{
 assert.match(production,/edusentia-native-v7\.5\.14/);
 assert.match(production,/028c5bf57e9ba2c11cb2334d2166f1339d9ac2446d7d8dda672624b3bbb43d3e/);
 assert.match(production,/fce8d9331efbfc498ebfa48335ae9a7b8d97d223d6a654ea5643f719c0867021/);
 assert.match(production,/1e07ed4484846addc16a050cbc3d857a6520d7db69d780ee137801fc49fc1dcf/);
 assert.match(production,/Edusentia-Enterprise-Neon-Previous-Setup-x64\.exe/);
 assert.doesNotMatch(production,/gradle.*assembleRelease|EDUSENTIA_NEON_ANDROID_KEYSTORE_BASE64|npm run build:android/);
 // The legacy Android publisher must remain non-public until the exact
 // permanently signed APK has passed physical-device acceptance.
 assert.doesNotMatch(legacy,/- 'native\/android\/\*\*'/);
 assert.doesNotMatch(legacy,/- 'native\/\*\*'/);
 assert.match(legacy,/workflow_dispatch: \{\}/);
 assert.match(legacy,/permissions:\s*\n\s*contents: read/);
 assert.match(legacy,/\n\s*publish:\s*\n[\s\S]*?\n\s*if: false/);
});
test("Cloudflare site shows EXE/MSI only with checked hashes and first-party download",()=>{
 for(const file of ["Edusentia-Enterprise-Neon-Setup-x64.exe","Edusentia-Enterprise-Neon-Windows-x64.msi","Edusentia-Enterprise-Neon-Previous-Setup-x64.exe"]){
  assert.equal(!file.includes("Previous"),html.includes('href="/downloads/'+file+'" download="'+file+'"'));
  assert.ok(staging.includes(file));
  assert.ok(header.includes('/downloads/'+file));
  assert.ok(pages.includes('$page/downloads/$asset'));
 }
 assert.match(html,/Native desktop v7\.6\.0/);
 assert.match(html,/Download Windows MSI/);
 assert.doesNotMatch(html,/earlier browser-backed|Download previous Windows EXE v7\.5\.14/);
 assert.match(staging,/msi_magic.*d0cf11e0a1b11ae1/);
 assert.match(staging,/sha256sum --check/);
 assert.match(staging,/MAX_ASSET_BYTES/);
 assert.match(pages,/native_release_ready:/);
 assert.match(pages,/needs\.check\.outputs\.native_release_ready == 'true'/);
 assert.match(pages,/Publish Native Windows EXE and MSI v7\.6\.0/);
 assert.match(pages,/Edusentia-Enterprise-Neon-Windows-x64\.msi/);
 assert.match(pages,/Edusentia-Enterprise-Neon-Previous-Setup-x64\.exe/);
});
