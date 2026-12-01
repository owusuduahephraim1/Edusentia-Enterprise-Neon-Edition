import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const workflow=fs.readFileSync(".github/workflows/deploy-public-site.yml","utf8");
const stage=fs.readFileSync("scripts/stage-native-downloads.sh","utf8");
const headers=fs.readFileSync("public-site/_headers","utf8");
const publisher=fs.readFileSync(".github/workflows/publish-public-installers.yml","utf8");
const page=fs.readFileSync("public-site/index.html","utf8");
const downloads=page.slice(page.indexOf('id="downloads"'),page.indexOf("</section>",page.indexOf('id="downloads"')));

test("all updater metadata comes from release and binds to the exact APK bytes",()=>{
  assert.match(publisher,/android-update\.json/);
  assert.match(publisher,/--argjson versionCode "\$ANDROID_VERSION_CODE"/);
  assert.match(publisher,/--arg sha256 "\$APK_SHA256"/);
  assert.match(stage,/METADATA="android-update\.json"/);
  assert.match(stage,/--pattern "\$METADATA"/);
  assert.match(stage,/apk_sha=\$\(sha256sum "\$DEST\/\$ANDROID"/);
  assert.match(stage,/\.sha256 == \$sha and \.sizeBytes == \$bytes/);
  assert.match(stage,/\.apkUrl == "https:\/\/edusentia\.com\/downloads\/Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(stage,/jq -e/);
});

test("Cloudflare publishes latest update metadata and checks byte-for-byte live verification",()=>{
  assert.match(workflow,/bash scripts\/stage-native-downloads\.sh/);
  assert.match(workflow,/https:\/\/edusentia-main\.pages\.dev/);
  assert.match(workflow,/android-update\.json/);
  assert.match(workflow,/cmp -s "\$temp\/android-update\.json" public-site\/downloads\/android-update\.json/);
  assert.match(workflow,/sha256sum --check SHA256SUMS\.txt/);
  assert.match(workflow,/workflow_run:/);
  assert.match(headers,/\/downloads\/android-update\.json/);
  assert.match(headers,/Content-Type: application\/json/);
  assert.match(headers,/Cache-Control: public, max-age=0, must-revalidate/);
});

test("download links still point to first-party Edusentia while verification stays internal",()=>{
  assert.match(downloads,/href="\/downloads\/Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(downloads,/href="\/downloads\/Edusentia-Enterprise-Neon-Setup-x64\.exe"/);
  assert.doesNotMatch(downloads,/github\.com|githubusercontent\.com|checksum/i);
});

test("production updater verification uses apex domain and verifies the exact published APK",()=> {
  assert.match(workflow,/name: Verify production Android updater endpoint and APK integrity/);
  assert.match(workflow,/base="https:\/\/edusentia\.com\/downloads"/);
  assert.match(workflow,/cmp -s "\$tmp\/android-update\.json" "\$local_manifest"/);
  assert.match(workflow,/sha256sum "\$tmp\/Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(workflow,/test "\$\(sha256sum "\$tmp\/Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(workflow,/and \.packageName == "app\.edusentia\.enterprise\.neon"/);
  assert.match(workflow,/and \.sha256 == \$sha and \.versionCode > 0/);
  assert.match(workflow,/Production edusentia\.com update manifest or APK did not match verified release/);
});
