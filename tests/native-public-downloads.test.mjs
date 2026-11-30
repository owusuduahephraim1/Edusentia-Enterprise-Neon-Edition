import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const workflow = fs.readFileSync(".github/workflows/publish-public-installers.yml", "utf8");
const releaseBase = "https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/releases/latest/download/";

test("public device builds publish actual APK and NSIS Windows EXE", () => {
  assert.match(workflow, /gradle :app:assembleRelease/);
  assert.match(workflow, /npm run build/);
  assert.match(workflow, /target\/release\/bundle\/nsis/);
  assert.match(workflow, /Edusentia-Enterprise-Neon-Android\.apk/);
  assert.match(workflow, /Edusentia-Enterprise-Neon-Setup-x64\.exe/);
  assert.match(workflow, /gh release create/);
  assert.match(workflow, /sha256sum --check/);
  assert.ok(releaseBase.startsWith("https://github.com/"));
});

test("public Android APK requires the permanent Edusentia signing key and pinned certificate", () => {
  assert.match(workflow, /EDUSENTIA_NEON_ANDROID_KEYSTORE_BASE64/);
  assert.match(workflow, /EDUSENTIA_NEON_ANDROID_KEY_ALIAS/);
  assert.match(workflow, /7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C/);
  assert.match(workflow, /apksigner/);
  assert.match(workflow, /EXPECTED_CERT_SHA256/);
  assert.doesNotMatch(workflow, /assembleDebug/);
});

test("Windows signature limitations are disclosed rather than misrepresented", () => {
  assert.match(workflow, /does not yet carry a trusted Windows Authenticode publisher signature/);
  assert.match(workflow, /SmartScreen/);
  assert.match(workflow, /--latest/);
});
