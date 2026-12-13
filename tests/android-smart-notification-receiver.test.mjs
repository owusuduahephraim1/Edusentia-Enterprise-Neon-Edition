import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const src=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const manifest=src("native/android/app/src/main/AndroidManifest.xml");
const code=src("native/android/app/src/main/java/app/edusentia/enterprise/neon/EdusentiaFirebaseMessagingService.java");
const gradle=src("native/android/app/build.gradle.kts");
test("Android retains API 23 and permanent signer, with FCM 25.x compatible SDK",()=>{
 assert.match(gradle,/minSdk = 23/);
 assert.match(gradle,/com\.google\.firebase:firebase-messaging:25\.1\.3/);
 assert.match(gradle,/EDUSENTIA_NEON_ANDROID_KEYSTORE/);
});
test("Android 13 notification permission is declared, FCM delivery never enabled accidentally",()=>{
 assert.match(manifest,/android.permission.POST_NOTIFICATIONS/);
 assert.match(manifest,/firebase_messaging_auto_init_enabled" android:value="false"/);
 assert.match(manifest,/android:enabled="@bool\/edusentia_push_enabled"/);
 assert.match(src("native/android/app/src/main/res/values/notification_features.xml"),/name="edusentia_push_enabled">false/);
 assert.match(manifest,/android:exported="false"/);
 assert.doesNotMatch(manifest,/google-services.json|FCM_SERVER_KEY|oauth_secret/i);
});
test("FCM receiver accepts only known reminder categories and always shows generic private messages",()=>{
 assert.match(code,/extends FirebaseMessagingService/);
 assert.match(code,/onMessageReceived\(RemoteMessage/);
 assert.match(code,/onNewToken\(String token\)/);
 assert.match(code,/!"attendance"\.equals\(category\) && !"sba"\.equals\(category\)/);
 assert.match(code,/ContextCompat.checkSelfPermission/);
 assert.match(code,/FLAG_IMMUTABLE/);
 assert.match(code,/getSystemService\(Context.NOTIFICATION_SERVICE\)/);
 assert.doesNotMatch(code,/studentId|student_name|learnerName|rawScore|password|score_value|FirebaseMessaging\.getInstance\(\)\.subscribeToTopic/);
});
