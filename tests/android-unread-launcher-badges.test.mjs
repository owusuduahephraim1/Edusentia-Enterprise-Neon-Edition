import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const badge=read("native/android/app/src/main/java/app/edusentia/enterprise/neon/EdusentiaNotificationBadge.java");
const service=read("native/android/app/src/main/java/app/edusentia/enterprise/neon/EdusentiaFirebaseMessagingService.java");
const activity=read("native/android/app/src/main/java/app/edusentia/enterprise/neon/MainActivity.java");
const js=read("frontend/native-smart-push-optin.js");
const app=read("frontend/app.js");
const manifest=read("native/android/app/src/main/AndroidManifest.xml");

test("Android supplies standard launcher badge semantics, without OEM-specific hacks",()=>{
  assert.match(badge,/NotificationChannel\.IMPORTANCE_LOW/);
  assert.match(badge,/channel\.setShowBadge\(true\)/);
  assert.match(badge,/\.setNumber\(count\)/);
  assert.match(badge,/\.setBadgeIconType\(NotificationCompat\.BADGE_ICON_SMALL\)/);
  assert.match(badge,/\.setOnlyAlertOnce\(true\)/);
  assert.match(badge,/\.setSilent\(true\)/);
  assert.match(badge,/VISIBILITY_PRIVATE/);
  assert.match(badge,/NotificationManager/);
  assert.match(badge,/Math\.min\(MAX_UNREAD/);
  assert.doesNotMatch(badge,/ShortcutBadger|com\.huawei\.android\.launcher|com\.sec\.android|reflection/i);
});
test("real server unread plus unseen FCM is capped and cleared on read or logout",()=>{
  assert.match(badge,/WEB_COUNT = "serverUnread"/);
  assert.match(badge,/PUSH_COUNT = "pendingPush"/);
  assert.match(badge,/getInt\(WEB_COUNT, 0\)/);
  assert.match(badge,/getInt\(PUSH_COUNT, 0\)/);
  assert.match(badge,/if \(acknowledgePush\) change\.putInt\(PUSH_COUNT, 0\)/);
  assert.match(badge,/if \(unread >= 0\) change\.putInt\(WEB_COUNT, clamp\(unread\)\)/);
  assert.match(badge,/manager\.cancel\(SUMMARY_TAG, SUMMARY_ID\)/);
  assert.match(badge,/manager\.cancel\("eds-academic-" \+ category, 1001\)/);
  assert.match(badge,/getSharedPreferences\(PREFS, Context\.MODE_PRIVATE\)/);
  assert.doesNotMatch(badge,/student_name|studentId|learner|password|sealedToken|FCM_SERVER_KEY/);
});
test("FCM attendance SBA and family generic messages update unread launcher summary",()=>{
  assert.match(service,/!"family"\.equals\(category\)/);
  assert.match(service,/!"attendance"\.equals\(category\)/);
  assert.match(service,/!"sba"\.equals\(category\)/);
  assert.match(service,/channel\.setShowBadge\(true\)/);
  assert.match(service,/EdusentiaNotificationBadge\.newPush\(this, remoteMessage\.getMessageId\(\)\)/);
  assert.match(badge,/MessageDigest\.getInstance\("SHA-256"\)/);
  assert.match(badge,/if \(digest\.equals\(value\)\) return/);
  assert.match(badge,/while \(recent\.size\(\) > 32\)/);
  assert.match(service,/A school update is available\. Sign in to view it\./);
  assert.match(service,/POST_NOTIFICATIONS/);
  assert.doesNotMatch(service,/data\.get\("studentId"\)|data\.get\("score"\)/);
});
test("native badge updates require trusted main-frame WebMessage origin and never contain tokens",()=>{
  assert.match(activity,/if \(!isMainFrame \|\| origin == null/);
  assert.match(activity,/isEdusentiaUri\(Uri\.parse\(view\.getUrl\(\)\)\)/);
  assert.match(activity,/if \("badge"\.equals\(type\)\)/);
  assert.match(activity,/input\.has\("count"\)/);
  assert.match(activity,/EdusentiaNotificationBadge\.setServerUnread/);
  assert.match(activity,/EdusentiaNotificationBadge\.clear\(this\)/);
  assert.match(activity,/FirebaseMessaging\.getInstance\(\)\.setAutoInitEnabled\(false\)/);
  assert.doesNotMatch(activity,/addJavascriptInterface\s*\(/);
});
test("authenticated server counts, mark-read, and family inbox acknowledgement reconcile badge",()=>{
  assert.match(app,/certified\("list_notifications"/);
  assert.match(app,/syncUnreadCount\?\.\(count\)/);
  assert.match(app,/syncUnreadCount\?\.\(unread,\{acknowledgePush:true\}\)/);
  assert.match(app,/mark_notifications_read/);
  assert.match(js,/function syncUnreadCount\(count,\{acknowledgePush=false\}=\{\}\)/);
  assert.match(js,/return native\("badge",fields\)/);
  assert.match(js,/const data=await call\("inbox"\)/);
  assert.match(js,/syncUnreadCount\(null,\{acknowledgePush:true\}\)/);
  assert.match(js,/Object\.freeze\(\{mount,syncUnreadCount\}\)/);
  assert.match(js,/native\("disable"\)\.catch/);
});
test("existing 7.6.2 signer and Firebase opt-in protections remain unchanged",()=>{
  assert.match(manifest,/firebase_messaging_auto_init_enabled" android:value="false"/);
  assert.match(manifest,/android.permission.POST_NOTIFICATIONS/);
  const build=read("native/android/app/build.gradle.kts");
  assert.match(build,/EDUSENTIA_NEON_ANDROID_KEYSTORE/);
  assert.match(build,/com\.google\.firebase:firebase-messaging:25\.1\.3/);
});
