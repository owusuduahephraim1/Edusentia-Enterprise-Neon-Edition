import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=p=>readFileSync(p,"utf8");
const release=read(".github/workflows/publish-android-v7-6-3-accepted.yml");
const site=read(".github/workflows/deploy-public-site.yml");

test("no automatic publication without physically accepted v7.6.3 APK",()=>{
  assert.match(release,/workflow_dispatch:\s*\n\s*inputs:/);
  assert.doesNotMatch(release,/\n  push:\n|\n  pull_request:\n/);
  assert.match(release,/PREVIOUS_TAG: edusentia-native-v7\.6\.2/);
  assert.match(release,/NEW_TAG: edusentia-native-v7\.6\.3/);
  assert.match(release,/ACCEPT_EDUSENTIA_V763_REAL_UNREAD_BADGE_AND_FAMILY_PRIVACY/);
  assert.match(release,/environment:\s*\n\s*name: edusentia-public-site/);
  assert.match(release,/github.actor == 'owusuduahephraim1'/);
  assert.match(release,/github.triggering_actor == github.actor/);
  assert.match(release,/accepted_apk_sha256:/);
});
test("release requires exact already-tested signed APK, never rebuilds",()=>{
  assert.match(release,/refs\/pull\/334\/head/);
  assert.match(release,/repos\/\$GITHUB_REPOSITORY\/pulls\/334/);
  assert.match(release,/git diff --quiet "\$source_sha" HEAD -- native\/android\//);
  assert.match(release,/edusentia-android-v7-6-3-unread-badge-private-acceptance/);
  assert.match(release,/Edusentia-Android-v7\.6\.3-PERMANENT-SIGNED-UNREAD-BADGE-CANDIDATE\.apk/);
  assert.match(release,/versionCode==706003/);
  assert.match(release,/versionName=="7\.6\.3"/);
  assert.match(release,/apkSha256==\$sha/);
  assert.match(release,/gitHeadSha==\$head/);
  assert.match(release,/sha256sum --check/);
  assert.match(release,/7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C/);
  assert.doesNotMatch(release,/gradle\s+:app:assemble|apksigner sign|zipalign/);
});
test("Windows 7.6.0 binaries retained and first-party download verification triggered",()=>{
  for(const name of [
    "Edusentia-Enterprise-Neon-Setup-x64.exe",
    "Edusentia-Enterprise-Neon-Windows-x64.msi",
    "Edusentia-Enterprise-Neon-Previous-Setup-x64.exe"
  ]) assert.match(release,new RegExp(name.replaceAll(".","\\.")));
  assert.match(release,/windows-sha256\.txt/);
  assert.match(site,/Publish Edusentia Android v7\.6\.3 unread badge after physical acceptance \(OWNER-PROTECTED\)/);
  assert.match(site,/Verify production Android updater endpoint and APK integrity/);
});
