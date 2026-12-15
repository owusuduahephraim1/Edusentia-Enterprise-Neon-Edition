import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=file=>readFileSync(file,"utf8");
const promotion=read(".github/workflows/publish-android-v7-6-2-accepted.yml");
const publicSite=read(".github/workflows/deploy-public-site.yml");
const oldAndroid=read(".github/workflows/publish-public-installers.yml");
const oldNative=read(".github/workflows/publish-native-release.yml");

test("only owner can manually promote previously accepted permanent signed bytes",()=>{
 assert.match(promotion,/workflow_dispatch:\s*\n\s*inputs:/);
 assert.doesNotMatch(promotion,/\n  push:\n|\n  pull_request:\n/);
 for(const key of ["candidate_run_id","accepted_apk_sha256","physical_acceptance","acceptance_reference"])
   assert.match(promotion,new RegExp("\\b"+key+":"));
 assert.match(promotion,/ACCEPT_EDUSENTIA_V762_REAL_ANDROID_AND_FAMILY_PRIVACY/);
 assert.match(promotion,/github\.actor == 'owusuduahephraim1'/);
 assert.match(promotion,/github\.triggering_actor == github\.actor/);
 assert.match(promotion,/github\.ref == 'refs\/heads\/main'/);
 assert.match(promotion,/environment:\s*\n\s*name: edusentia-public-site/);
 assert.match(promotion,/git diff --quiet "\$source_sha" HEAD -- native\/android\//);
 assert.match(promotion,/gh api "repos\/\$GITHUB_REPOSITORY\/pulls\/332"/);
});
test("only exact same artifact is published, not rebuilt, re-signed or debug APK",()=>{
 assert.match(promotion,/actions\/download-artifact@v4/);
 assert.match(promotion,/github-token:/);
 assert.match(promotion,/SHA256SUMS\.txt/);
 assert.match(promotion,/sha256sum --check/);
 assert.match(promotion,/ACCEPTED_SHA/);
 assert.match(promotion,/acceptance-provenance\.json/);
 assert.match(promotion,/gitHeadSha==\$head/);
 assert.match(promotion,/githubRunId==\$run/);
 assert.match(promotion,/CERT_SHA:/);
 assert.match(promotion,/7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C/);
 assert.match(promotion,/apksigner|APKSIGNER|signer/);
 assert.match(promotion,/versionCode=='706002'|versionCode='706002'/);
 assert.match(promotion,/gh release create "\$NEW_TAG"/);
 assert.doesNotMatch(promotion,/gradle :app:assemble|npm run build:android|apksigner sign|\bzipalign\b/);
});
test("Windows EXE MSI and previous installer always carried forward unchanged",()=>{
 for(const name of [
  "Edusentia-Enterprise-Neon-Setup-x64.exe",
  "Edusentia-Enterprise-Neon-Windows-x64.msi",
  "Edusentia-Enterprise-Neon-Previous-Setup-x64.exe"
 ])assert.ok(promotion.includes(name));
 assert.match(promotion,/--pattern 'SHA256SUMS\.txt'/);
 assert.match(promotion,/windows-sha256\.txt/);
 assert.match(promotion,/sha256sum --check/);
 assert.match(promotion,/PREVIOUS_TAG: edusentia-native-v7\.6\.0/);
});
test("public website verifier listens to accepted-release success, not private build",()=>{
 assert.match(publicSite,/Publish Edusentia Android v7\.6\.2 after physical acceptance \(OWNER-PROTECTED\)/);
 assert.match(publicSite,/github\.event\.workflow_run\.conclusion == 'success'/);
 assert.match(publicSite,/bash scripts\/stage-native-downloads\.sh/);
 assert.match(publicSite,/Verify production Android updater endpoint and APK integrity/);
 assert.doesNotMatch(publicSite,/Edusentia Android 7\.6\.2 permanent-signed physical acceptance \(PRIVATE\)/);
});
test("legacy public APK pipelines cannot silently replace production v7.5.14",()=>{
 for(const text of [oldAndroid,oldNative]){
  const events=text.slice(0,text.indexOf("jobs:"));
  assert.match(events,/workflow_dispatch: \{\}/);
  assert.doesNotMatch(events,/\n\s*push:/);
  assert.match(events,/permissions:\s*\n\s*contents: read/);
  assert.match(text,/\n  publish:\s*\n[\s\S]*?\n\s*if: false/);
 }
});
