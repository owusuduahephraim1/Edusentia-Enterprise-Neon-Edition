# Edusentia Android Native FCM Receiver (DISABLED, NO PUBLIC RELEASE)

This isolated branch stages a **native Firebase Cloud Messaging receiver** for academic-task notifications; it does not activate Android push or schedule a customer message.

## Build and compatibility
- Preserve applicationId `app.edusentia.enterprise.neon`, minSdk 23, target SDK 36 and current production signing certificate.
- Pin Firebase Cloud Messaging 25.1.3. Firebase Messaging 26.x requires a higher minimum SDK, which would exclude Android 6 devices currently supported by Edusentia.
- Android manifest declares Android 13+ `POST_NOTIFICATIONS`, but does not request permission while push is disabled.
- Receiver service uses `@bool/edusentia_push_enabled=false`; FCM auto-init and analytics collection are disabled by default.
- If a legitimate, authenticated push eventually reaches the receiver, only types `attendance` or `sba` are accepted and Android displays generic, privacy-safe text. The tap opens Edusentia only, not arbitrary data-supplied URLs.
- FCM registration tokens are never logged, stored, sent or associated with a tenant by this source-only scaffolding.

## Requirements before enabling
1. Set up a dedicated Firebase project for Edusentia, register the existing Android application ID and verify package signature. Obtain project options through protected build inputs; never commit service-account JSON, device tokens or app-specific secrets.
2. Add user-initiated Android 13+ permission request and opt-in settings **after a verified login**.
3. Build the authorized tenant+user+device token lifecycle at the Cloudflare API: authenticated enrollment, renewal and revocation on logout, tenant switch, teacher reassignment, token invalidation. Store opaque tokens encrypted and access-controlled.
4. Implement dedicated scheduled Cloudflare FCM HTTP v1 OAuth2 delivery with fresh school database verification, de-duplication, notification quiet hours, and bounded retry; never piggyback the existing email dispatcher.
5. Confirm actual device delivery on a test Android phone with network disabled/reconnected, background battery restrictions, notification denial, role reassignment, attendance completion, and partial/approved SBA. No learner names, marks or phone/email are allowed in lock-screen payloads.
6. After protected sign-off, change only the approved receiver setting, use the existing permanent Android signing key and publish an APK with verified package identity, signature, SHA-256 and update manifest. The Windows v7.6.0 build and existing downloaded Android APK must remain untouched until the gate passes.

**The branch is intentionally not mergeable for public deployment until these preconditions are met.** A merge to main automatically triggers signed Android release workflows, so source-only QA must remain isolated.

## Protected Firebase Android build configuration

The debug/production app can now receive the four non-secret Android project identifiers via the protected build environment: `EDUSENTIA_ANDROID_FIREBASE_APP_ID`, `EDUSENTIA_ANDROID_FIREBASE_SENDER_ID`, `EDUSENTIA_ANDROID_FIREBASE_PROJECT_ID` and `EDUSENTIA_ANDROID_FIREBASE_API_KEY`. Gradle rejects partial/invalid configurations. **A Firebase server/service-account key is never compiled into the APK.** Project IDs alone do not enable token registration, auto-init, FCM message handling or permission requests: the receiver flag and auto-init are still false. The app remains on the unchanged package ID and release signing identity.
