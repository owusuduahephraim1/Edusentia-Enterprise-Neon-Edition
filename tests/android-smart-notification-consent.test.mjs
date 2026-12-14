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
 assert.match(native,/Collections.singleton\("https:\/\/owusuduahephraim1.github.io"\)/);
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
 assert.match(js,/credentials:"include"/);
 assert.match(js,/\["class_teacher","subject_teacher"\]/);
 assert.match(html,/native-smart-push-optin\.js\?v=20261214-android-consent-gated/);
});
test('signed-production FCM receiver remains disabled until separate protected release',()=>{
 assert.match(manifest,/firebase_messaging_auto_init_enabled" android:value="false"/);
 assert.match(manifest,/android:enabled="@bool\/edusentia_push_enabled"/);
 const settings=read('native/android/app/src/main/res/values/notification_features.xml');
 assert.match(settings,/edusentia_push_enabled">false/);
});
