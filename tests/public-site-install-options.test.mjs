import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const page=fs.readFileSync("public-site/index.html","utf8");
const styles=fs.readFileSync("public-site/styles.css","utf8");
const releaseWorkflow=fs.readFileSync(".github/workflows/publish-public-installers.yml","utf8");
const siteWorkflow=fs.readFileSync(".github/workflows/deploy-public-site.yml","utf8");
const staging=fs.readFileSync("scripts/stage-native-downloads.sh","utf8");
const headers=fs.readFileSync("public-site/_headers","utf8");
const apk="Edusentia-Enterprise-Neon-Android.apk";
const exe="Edusentia-Enterprise-Neon-Setup-x64.exe";
const msi="Edusentia-Enterprise-Neon-Windows-x64.msi";
const previous="Edusentia-Enterprise-Neon-Previous-Setup-x64.exe";
const section=page.slice(page.indexOf('<section class="install-section"'),page.indexOf("</section>",page.indexOf('<section class="install-section"')));

test("official first-party links download Android APK, native Windows EXE/MSI and previous Windows installer",()=>{
  assert.match(section,/id="downloads"/);
  assert.match(page,/href="#downloads">Downloads<\/a>/);
  assert.match(section,/Download Android APK/);
  assert.match(section,/Download Windows EXE/);
  assert.match(section,/Download Windows MSI/);
  assert.match(section,/Download previous Windows EXE v7\.5\.14/);
  assert.ok(section.includes('href="/downloads/'+apk+'" download="'+apk+'"'));
  for(const asset of [exe,msi,previous])assert.ok(section.includes('href="/downloads/'+asset+'" download="'+asset+'"'));
  assert.doesNotMatch(section,/github\.com|githubusercontent\.com|releases\/latest/);
  assert.doesNotMatch(section,/Verify download checksums|Files are hosted in/);
  assert.match(releaseWorkflow,/gh release create/);
  assert.match(fs.readFileSync(".github/workflows/publish-native-windows-760.yml","utf8"),/Publish Native Windows EXE and MSI v7\.6\.0 \(OWNER-PROTECTED\)/);
  assert.match(siteWorkflow,/Publish Native Windows EXE and MSI v7\.6\.0/);
});

test("professional Android robot and Windows four-pane iconography is present",()=>{
  assert.match(section,/install-device__icon--android/);
  assert.match(section,/install-device__icon--windows/);
  assert.match(section,/viewBox="0 0 48 48"/);
  assert.match(styles,/\.install-device__icon--android\{background:#e7f6e8;color:#298f47/);
  assert.match(styles,/\.install-device__icon--windows\{background:#e6f3ff;color:#0875ce/);
  assert.match(styles,/\.install-section__grid\{/);
  assert.match(styles,/@media\(max-width:720px\)/);
});

test("Cloudflare Pages builds verified same-origin installer assets without a browser redirect",()=>{
  for(const asset of [apk,exe,msi,previous]){
    assert.ok(staging.includes(asset));
    assert.ok(headers.includes("/downloads/"+asset));
    assert.ok(siteWorkflow.includes("page/downloads/$asset"));
  }
  assert.match(staging,/gh release download/);
  assert.match(staging,/sha256sum --check/);
  assert.match(staging,/android_magic.*504b/);
  assert.match(staging,/windows_magic.*4d5a/);
  assert.match(staging,/msi_magic.*d0cf11e0a1b11ae1/);
  assert.match(staging,/legacy_magic.*4d5a/);
  assert.match(staging,/1e07ed4484846addc16a050cbc3d857a6520d7db69d780ee137801fc49fc1dcf/);
  assert.match(staging,/MAX_ASSET_BYTES/);
  assert.match(siteWorkflow,/bash scripts\/stage-native-downloads\.sh/);
  assert.match(siteWorkflow,/Verify first-party installer files and download response headers/);
  assert.match(siteWorkflow,/gh\b|GH_TOKEN/);
  assert.match(siteWorkflow,/workflow_run:/);
  assert.match(headers,/Content-Disposition: attachment; filename="Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(headers,/Content-Disposition: attachment; filename="Edusentia-Enterprise-Neon-Setup-x64\.exe"/);
});

test("Open Platform and accurate installation instructions remain after removing download-card fine print",()=>{
  assert.match(page,/class="nav-cta" href="https:\/\/app\.edusentia\.com\//);
  assert.match(section,/href="https:\/\/app\.edusentia\.com\/"[^>]*>Open Platform/);
  assert.match(section,/Android 6\.0 or newer/);
  assert.match(section,/internet connection is required/);
  assert.match(section,/responsive Edusentia native Windows application/);
  assert.match(section,/independent sign-in session/);
  assert.match(section,/Windows 10\/11/);
  assert.match(section,/Native desktop v7\.6\.0/);
  assert.doesNotMatch(section,/It launches the official platform in Chrome or Edge app mode/);
  assert.doesNotMatch(section,/Windows EXE · Browser-backed desktop setup · Chrome or Edge recommended/);
  assert.doesNotMatch(section,/Requires an internet connection and a supported desktop browser/);
  assert.doesNotMatch(section,/Windows SmartScreen may display an unverified publisher warning/);
  assert.doesNotMatch(section,/Signed with Edusentia's permanent Android release certificate/);
  assert.match(section,/Android APK · Direct download/);
  assert.doesNotMatch(section,/class="install-device__fineprint"/);
  assert.doesNotMatch(section,/No separate installer download is required|Add to Home screen/);
});

test("Owner-confirmed Edusentia business inbox is published consistently as mailto contact",()=>{
  assert.match(page,/href="mailto:info@edusentia.com"/);
  assert.match(page,/Email Edusentia Business Enquiries at info@edusentia.com/);
  assert.match(page,/For enquiries, email/);
  assert.doesNotMatch(page,/Business email setup is in progress/);
  for(const file of ["public-site/privacy.html","public-site/security.html"]){
    const content=fs.readFileSync(file,"utf8");
    assert.match(content,/href="mailto:info@edusentia.com"/,file);
    assert.doesNotMatch(content,/Business email setup is in progress/,file);
  }
  const chatbot=fs.readFileSync("public-site/chat-assistant.js","utf8");
  assert.match(chatbot,/url:"mailto:info@edusentia.com"/);
  assert.match(chatbot,/Do not include passwords, security codes or private student records/);
});
