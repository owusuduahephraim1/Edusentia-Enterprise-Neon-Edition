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

test("native updater only trusts first-party HTTPS and fixed Android package identity", () => {
  assert.match(native, /METADATA_URL = "https:\/\/edusentia\.com\/downloads\/android-update\.json"/);
  assert.match(native, /APK_URL = "https:\/\/edusentia\.com\/downloads\/Edusentia-Enterprise-Neon-Android\.apk"/);
  assert.match(native, /EXPECTED_PACKAGE = "app\.edusentia\.enterprise\.neon"/);
  assert.match(native, /setInstanceFollowRedirects\(false\)/);
  assert.match(native, /schemaVersion/);
  assert.match(native, /release\.versionCode <= getInstalledVersionCode\(\)/);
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

test("signed Android release publishes one checksum-verified manifest with version and official URL", () => {
  assert.match(publish, /android-update\.json/);
  assert.match(publish, /--argjson versionCode "\$ANDROID_VERSION_CODE"/);
  assert.match(publish, /--argjson sizeBytes "\$APK_BYTES"/);
  assert.match(publish, /--arg sha256 "\$APK_SHA256"/);
  assert.match(publish, /sha256sum --check/);
  assert.match(publish, /gh release create/);
});

test("direct APK updater persists its six-hour check throttle and respects shutdown", () => {
  assert.match(native, /CHECK_INTERVAL_MS = 6L \* 60L \* 60L \* 1000L/);
  assert.match(native, /getSharedPreferences\(UPDATE_PREFS, Context\.MODE_PRIVATE\)/);
  assert.match(native, /getLong\(LAST_CHECK_KEY, 0L\)/);
  assert.match(native, /putLong\(LAST_CHECK_KEY, lastAttemptMs\)\.apply\(\)/);
  assert.match(native, /private void startDownload\(Update release\) \{\s*if \(closed \|\| running\) return;/);
});

test("native Updates control is available on sign-in and can check immediately", () => {
  assert.match(activity, /addNativeUpdateControl\(root\)/);
  assert.match(activity, /root\.addView\(nativeUpdateButton, params\)/);
  assert.match(activity, /setPositiveButton\("Check now", null\)/);
  assert.match(activity, /nativeApkUpdater\.checkNow\(\)/);
  assert.match(activity, /nativeApkUpdater\.installReadyUpdate\(\)/);
  assert.match(activity, /nativeUpdateDetails\(\)/);
  assert.match(native, /void checkNow\(\)/);
  assert.match(native, /private void startCheck\(\)/);
  assert.match(native, /void checkIfDue\(\)/);
  assert.match(native, /CHECK_INTERVAL_MS/);
});

test("manual updates visibly report status and preserve APK checks and mobile consent", () => {
  for (const label of ["Checking...", "Up to date", "Downloading...", "Ready to install",
                        "Check failed", "Update available", "Permission needed"]) {
    assert.ok(native.includes('"' + label + '"'), "Missing native status: " + label);
  }
  assert.match(native, /getLastAttemptMs\(\)/);
  assert.match(native, /setStatusListener\(StatusListener listener\)/);
  assert.match(native, /void installReadyUpdate\(\)/);
  assert.match(native, /verifyArchive\(staged, release\.versionCode\)/);
  assert.match(native, /release\.sha256\.equals\(toHex\(digest\.digest\(\)\)\)/);
  assert.match(native, /offerMeteredDownload\(release\)/);
});

test("floating native Updates control hides after completed manual checks", () => {
  assert.match(activity, /manualUpdateCheckActive = true;/);
  assert.match(activity, /isFinishedManualUpdateStatus\(title\)/);
  assert.match(activity, /manualUpdateCheckActive = false;/);
  assert.match(activity, /nativeUpdatesDismissed = true;/);
  assert.match(activity, /signInViewVisible && !nativeUpdatesDismissed/);
  assert.match(activity, /nativeUpdateButton\.setVisibility\(View\.GONE\)/);
  assert.match(activity, /refreshNativeUpdateVisibility\(\)/);
});

test("native updater hides on authenticated SPA workspace without reading credentials", () => {
  assert.match(activity, /configureNativeUpdatesViewBridge\(\)/);
  assert.match(activity, /WebViewCompat\.addWebMessageListener\(webView, "EdusentiaNativeUpdateVisibility"/);
  assert.match(activity, /Collections\.singleton\("https:\/\/owusuduahephraim1\.github\.io"\)/);
  assert.match(activity, /!isMainFrame/);
  assert.match(activity, /isEdusentiaUri\(Uri\.parse\(view\.getUrl\(\)\)\)/);
  assert.match(activity, /new MutationObserver\(announce\)/);
  assert.match(activity, /document\.getElementById\('appShell'\)/);
  assert.match(activity, /document\.getElementById\('authView'\)/);
  assert.match(activity, /signInViewVisible = "sign-in"\.equals\(state\)/);
  assert.match(activity, /observeNativeUpdateVisibility\(view, url\)/);
  assert.doesNotMatch(activity, /document\.getElementById\('password'\)/);
});
