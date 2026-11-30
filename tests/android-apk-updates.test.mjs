import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const native = fs.readFileSync(
  "native/android/app/src/main/java/app/edusentia/enterprise/neon/NativeApkUpdater.java", "utf8"
);
const activity = fs.readFileSync(
  "native/android/app/src/main/java/app/edusentia/enterprise/neon/MainActivity.java", "utf8"
);
const manifest = fs.readFileSync("native/android/app/src/main/AndroidManifest.xml", "utf8");
const provider = fs.readFileSync("native/android/app/src/main/res/xml/apk_update_paths.xml", "utf8");
const build = fs.readFileSync("native/android/app/build.gradle.kts", "utf8");
const publish = fs.readFileSync(".github/workflows/publish-public-installers.yml", "utf8");
const stage = fs.readFileSync("scripts/stage-native-downloads.sh", "utf8");
const deploy = fs.readFileSync(".github/workflows/deploy-public-site.yml", "utf8");
const headers = fs.readFileSync("public-site/_headers", "utf8");

test("native updater only trusts first-party HTTPS and fixed Android package identity", () => {
  assert.match(native, /METADATA_URL = "https:\/\/edusentia\.com\/downloads\/android-update\.json"/);
  assert.match(native, /APK_URL = "https:\/\/edusentia\.com\/downloads\/Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(native, /EXPECTED_PACKAGE = "app\.edusentia\.enterprise\.neon"/);
  assert.match(native, /setInstanceFollowRedirects\(false\)/);
  assert.match(native, /schemaVersion/);
  assert.match(native, /release\.versionCode > getInstalledVersionCode\(\)/);
  assert.match(native, /version <= getInstalledVersionCode\(\)/);
  assert.match(native, /MAX_APK_BYTES/);
});

test("update download independently verifies SHA-256, package and permanent signer", () => {
  assert.match(native, /MessageDigest\.getInstance\("SHA-256"\)/);
  assert.match(native, /sha256\.equals\(toHex\(digest\.digest\(\)\)\)/);
  assert.match(native, /getPackageArchiveInfo/);
  assert.match(native, /getApkContentsSigners/);
  assert.match(native, /EXPECTED_SIGNER_SHA256/);
  assert.match(native, /7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C/);
  assert.match(publish, /EXPECTED_CERT_SHA256: "7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C"/);
  assert.doesNotMatch(native, /INSTALL_PACKAGES|USER_ACTION_NOT_REQUIRED/);
});

test("Wi-Fi downloads can be automatic; mobile data and Android installs need user consent", () => {
  assert.match(native, /isWifiOrEthernet\(\)/);
  assert.match(native, /offerMeteredDownload\(release\)/);
  assert.match(native, /setPositiveButton\("Download update"/);
  assert.match(native, /setPositiveButton\("Install update"/);
  assert.match(native, /canRequestPackageInstalls\(\)/);
  assert.match(native, /Settings\.ACTION_MANAGE_UNKNOWN_APP_SOURCES/);
  assert.match(native, /Intent\.ACTION_VIEW/);
  assert.match(native, /Intent\.FLAG_GRANT_READ_URI_PERMISSION/);
  assert.match(manifest, /android\.permission\.REQUEST_INSTALL_PACKAGES/);
  assert.match(manifest, /android:exported="false"/);
  assert.match(provider, /<cache-path name="verified-apk-updates" path="updates\/"/);
  assert.match(build, /implementation\("androidx\.core:core:/);
});

test("Play-distributed apps continue Play In-App Updates and sideloaded apps opt into updater", () => {
  assert.match(activity, /checkForPlayUpdate\(\)/);
  assert.match(activity, /resumePlayUpdateIfNeeded\(\)/);
  assert.match(activity, /nativeApkUpdater\.checkIfDue\(\)/);
  assert.match(activity, /nativeApkUpdater\.shutdown\(\)/);
  assert.match(native, /"com\.android\.vending"\.equals\(installer\)/);
});

test("release publishes one exact manifest matching the APK, and first-party Pages serves it", () => {
  assert.match(publish, /android-update\.json/);
  assert.match(publish, /--argjson versionCode "\$ANDROID_VERSION_CODE"/);
  assert.match(publish, /--argjson sizeBytes "\$APK_BYTES"/);
  assert.match(publish, /--arg sha256 "\$APK_SHA256"/);
  assert.match(stage, /--pattern "\$METADATA"/);
  assert.match(stage, /jq -e --arg sha "\$apk_sha"/);
  assert.match(stage, /\.sha256 == \$sha and \.sizeBytes == \$bytes/);
  assert.match(deploy, /android-update\.json/);
  assert.match(deploy, /cmp -s "\$temp\/android-update\.json" public-site\/downloads\/android-update\.json/);
  assert.match(headers, /\/downloads\/android-update\.json/);
  assert.match(headers, /Content-Type: application\/json/);
});
