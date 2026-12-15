import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(p,"utf8");
const legacy=[
 ".github/workflows/publish-public-installers.yml",
 ".github/workflows/publish-native-release.yml"
];

test("neither historical Android publisher can run automatically on native source merges",()=>{
 for(const file of legacy){
  const yaml=read(file);
  const header=yaml.slice(0,yaml.indexOf("jobs:"));
  assert.match(header,/\bon:\s*\n\s*workflow_dispatch:\s*\{\}/,file);
  assert.doesNotMatch(header,/\n\s+push:/,file+" still allows auto publication");
  assert.match(header,/permissions:\s*\n\s*contents:\s*read/,file+" still has release-write permission");
 }
});

test("legacy publisher cannot create a public GitHub release without accepted physical APK",()=>{
 for(const file of legacy){
  const yaml=read(file);
  assert.match(yaml,/\n  publish:\s*\n(?:[^\n]*\n){0,10}\s+if: false\s*(?:\n|$)/,file);
 }
});

test("existing on-device updater and first-party download endpoint remain intact",()=>{
 const updater=read("native/android/app/src/main/java/app/edusentia/enterprise/neon/NativeApkUpdater.java");
 const stage=read("scripts/stage-native-downloads.sh");
 const publicSite=read(".github/workflows/deploy-public-site.yml");
 assert.match(updater,/EXPECTED_SIGNER_SHA256/);
 assert.match(updater,/android-update\.json/);
 assert.match(stage,/sha256sum --check/);
 assert.match(stage,/APK_URL|Edusentia-Enterprise-Neon-Android\.apk/);
 assert.match(publicSite,/Verify production Android updater endpoint and APK integrity/);
});
