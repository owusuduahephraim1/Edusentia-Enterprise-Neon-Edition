import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page=fs.readFileSync("public-site/index.html","utf8");
const styles=fs.readFileSync("public-site/styles.css","utf8");
const workflow=fs.readFileSync(".github/workflows/publish-public-installers.yml","utf8");
const release="https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/releases/latest/download/";

test("homepage advertises real Android APK and Windows EXE binary downloads",()=>{
  assert.match(page,/id="downloads"/);
  assert.match(page,/href="#downloads">Downloads<\/a>/);
  assert.match(page,/Download Android APK/);
  assert.match(page,/Download Windows EXE/);
  assert.ok(page.includes(release+"Edusentia-Enterprise-Neon-Android.apk"));
  assert.ok(page.includes(release+"Edusentia-Enterprise-Neon-Setup-x64.exe"));
  assert.ok(page.includes(release+"SHA256SUMS.txt"));
  assert.match(workflow,/gh release create/);
  assert.match(styles,/\.install-section__grid\{/);
  assert.match(styles,/@media\(max-width:720px\)/);
});

test("homepage preserves browser access and explains installation security",()=>{
  assert.match(page,/class="nav-cta" href="https:\/\/app\.edusentia\.com\//);
  assert.match(page,/href="https:\/\/app\.edusentia\.com\/"[^>]*>Open Platform/);
  assert.match(page,/Android 6\.0 or newer/);
  assert.match(page,/SmartScreen may display an unverified publisher warning/);
  assert.match(page,/internet connection is required/);
  assert.doesNotMatch(page,/Add to Home screen/);
  assert.doesNotMatch(page,/No separate installer download is required/);
});
