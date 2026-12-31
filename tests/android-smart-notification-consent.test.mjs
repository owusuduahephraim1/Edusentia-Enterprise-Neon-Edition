import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const native=read('native/android/app/src/main/java/app/edusentia/enterprise/neon/MainActivity.java');
const manifest=read('native/android/app/src/main/AndroidManifest.xml');
const js=read('frontend/native-smart-push-optin.js');
const html=read('frontend/index.html');
test('Android requests notification permission only after trusted main-frame explicit request',()=>{
 assert.match(native,/addWebMessageListener\(webView, "EdusentiaAndroidPush"/);
 assert.match(native,/Collections.singleton\("https:\/\/app\.edusentia\.com"\)/);
 assert.match(native,/!isMainFrame/);
 assert.match(native,/isEdusentiaUri\(Uri.parse\(view.getUrl\(\)\)\)/);
 assert.match(native,/if \(!"enable".equals\(type\)\) return/);
 assert.match(native,/Build.VERSION.SDK_INT >= 33/);
 assert.match(native,/Manifest.permission.POST_NOTIFICATIONS/);
 assert.match(native,/onRequestPermissionsResult/);
 assert.doesNotMatch(native,/webView\.addJavascriptInterface\s*\(/);
});
test('FCM token returned only to verified origin-scoped JS listener; never logged or stored',()=>{
 assert.match(native,/requestFirebaseToken/);
 assert.match(native,/getToken\(\)\.addOnCompleteListener/);
 assert.match(native,/reply.postMessage\(payload.toString\(\)\)/);
 assert.doesNotMatch(native,/Log\.[a-zA-Z]+\([^\n]*token/);
 assert.match(native,/setAutoInitEnabled\(false\)/);
 assert.match(native,/deleteToken\(\)/);
 assert.match(js,/body.*consent:true|consent:true/);
 assert.doesNotMatch(js,/localStorage\.setItem|console\.log\(/);
});
test('web opt-in checks authenticated Worker readiness BEFORE requesting native token',()=>{
 assert.match(js,/GET","\/api\/smart-push\/preferences"/);
 assert.match(js,/if\(!preferences.enabled\)/);
 assert.match(js,/native\("enable"\)/);
 assert.match(js,/POST","\/api\/smart-push\/device"/);
 assert.match(js,/DELETE","\/api\/smart-push\/device"/);
 assert.match(js,/PUT","\/api\/smart-push\/preferences"/);
 assert.match(js,/quietStart:prefsForm\.elements\.quietStart\.value/);
 assert.match(js,/quietEnd:prefsForm\.elements\.quietEnd\.value/);
 assert.match(js,/attendance:prefsForm\.elements\.attendance\.checked/);
 assert.match(js,/sba:prefsForm\.elements\.sba\.checked/);
 assert.match(js,/logoutButton/);
 assert.match(js,/native\("disable"\)\.catch/);
 assert.match(js,/credentials:"include"/);
 assert.match(js,/\["class_teacher","subject_teacher"\]/);
 assert.match(html,/native-smart-push-optin\.js\?v=/);
});
test('FCM rotation stores no token and only re-enrolls after previously consented session',()=>{
 const receiver=read('native/android/app/src/main/java/app/edusentia/enterprise/neon/EdusentiaFirebaseMessagingService.java');
 assert.match(receiver,/putBoolean\("needsRebind", true\)/);
 assert.doesNotMatch(receiver,/putString\([^\n]*token/);
 assert.match(native,/if \("status"\.equals\(type\)\)/);
 assert.match(native,/if \("confirm"\.equals\(type\)\)/);
 assert.match(js,/preferences\.registeredDeviceCount>0/);
 assert.match(js,/native\("status"\)/);
 assert.match(js,/nativeState\.status==="refresh_required"/);
 assert.match(js,/outcome\.registered/);
 assert.match(js,/native\("confirm"\)/);
 assert.ok(js.indexOf('if(!outcome.registered)')<js.indexOf('native("confirm")'));
});
test('FCM auto-init remains OFF, with signed receiver restricted to the reviewed release overlay',()=>{
 assert.match(manifest,/firebase_messaging_auto_init_enabled" android:value="false"/);
 assert.match(manifest,/android:enabled="@bool\/edusentia_push_enabled"/);
 const settings=read('native/android/app/src/main/res/values/notification_features.xml');
 assert.match(settings,/edusentia_push_enabled">false/);
});

test('both debug and protected signed candidate receiver require explicit authenticated device consent',()=>{
 const debug=read('native/android/app/src/debug/res/values/notification_features.xml');
 const release=read('native/android/app/src/main/res/values/notification_features.xml');
 assert.match(debug,/<bool name="edusentia_push_enabled">true<\/bool>/);
 assert.match(release,/<bool name="edusentia_push_enabled">false<\/bool>/);
 const accepted=read('native/android/app/src/release/res/values/notification_features.xml');
 assert.match(accepted,/<bool name="edusentia_push_enabled">true<\/bool>/);
 assert.match(manifest,/firebase_messaging_auto_init_enabled" android:value="false"/);
 const service=read('native/android/app/src/main/java/app/edusentia/enterprise/neon/EdusentiaFirebaseMessagingService.java');
 assert.match(service,/onMessageReceived\(RemoteMessage remoteMessage\)/);
 assert.match(service,/POST_NOTIFICATIONS/);
 assert.match(service,/data.get\("category"\)/);
 assert.doesNotMatch(service,/getNotification\(\)\.getTitle\(\)|Log\.d\([^\n]*token/);
});

test('debug APK uses only isolated staging for navigation and both message bridges',()=>{
 assert.ok(native.includes('STAGING_HOST = "edusentia-library-staging.pages.dev"'));
 assert.ok(native.includes('HOME_URL = BuildConfig.DEBUG ? "https://" + STAGING_HOST'));
 assert.equal(native.split('BuildConfig.DEBUG ? Collections.singleton("https://" + STAGING_HOST)').length-1,2);
 assert.ok(native.includes('if (BuildConfig.DEBUG) return !isEdusentiaUri(uri);'));
 assert.ok(native.includes('uri.getEncodedAuthority()'));
 assert.ok(native.includes('(host + ":443").equalsIgnoreCase(authority)'));
 assert.equal(native.split('!isMainFrame || !isEdusentiaUri(origin)').length-1,2);
 assert.equal(native.split('Collections.singleton("https://app.edusentia.com")').length-1,2);
 assert.doesNotMatch(native,/github\.io/);
});
