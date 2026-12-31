plugins { id("com.android.application") }

val releaseStore = System.getenv("EDUSENTIA_NEON_ANDROID_KEYSTORE")
val releaseStorePassword = System.getenv("EDUSENTIA_NEON_ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = System.getenv("EDUSENTIA_NEON_ANDROID_KEY_ALIAS")
val releaseKeyPassword = System.getenv("EDUSENTIA_NEON_ANDROID_KEY_PASSWORD")
val hasReleaseSigning = !releaseStore.isNullOrBlank() && !releaseStorePassword.isNullOrBlank() && !releaseKeyAlias.isNullOrBlank() && !releaseKeyPassword.isNullOrBlank()

/*
 * Android Firebase project identifiers (NOT a service-account key) are injected
 * only from a protected owner-controlled native build. A partial project
 * configuration is rejected rather than silently using the wrong Firebase app.
 * Public Android IDs never authorize server sends. Receiver and auto-init
 * are separately controlled; release candidate receiver is enabled only
 * for owner-reviewed physical-device acceptance. Firebase auto-init remains
 * disabled until an authenticated user explicitly opts in.
 */
val firebaseAppId = (System.getenv("EDUSENTIA_ANDROID_FIREBASE_APP_ID") ?: "").trim()
val firebaseSenderId = (System.getenv("EDUSENTIA_ANDROID_FIREBASE_SENDER_ID") ?: "").trim()
val firebaseProjectId = (System.getenv("EDUSENTIA_ANDROID_FIREBASE_PROJECT_ID") ?: "").trim()
val firebaseApiKey = (System.getenv("EDUSENTIA_ANDROID_FIREBASE_API_KEY") ?: "").trim()
val firebaseIds = listOf(firebaseAppId,firebaseSenderId,firebaseProjectId,firebaseApiKey)
if (firebaseIds.any { it.isNotEmpty() } && firebaseIds.any { it.isEmpty() }) {
  throw GradleException("EDUSENTIA_ANDROID_FIREBASE_PARTIAL_PROJECT_CONFIG")
}
if (firebaseIds.all { it.isNotEmpty() } &&
    (!firebaseSenderId.matches(Regex("[0-9]{5,20}")) ||
     !firebaseProjectId.matches(Regex("[a-zA-Z0-9-]{4,80}")) ||
     firebaseIds.any { it.length > 180 || it.any(Char::isWhitespace) })) {
  throw GradleException("EDUSENTIA_ANDROID_FIREBASE_INVALID_PROJECT_CONFIG")
}

android {
  namespace = "app.edusentia.enterprise.neon"
  compileSdk = 36
  defaultConfig {
    applicationId = "app.edusentia.enterprise.neon"
    minSdk = 23
    targetSdk = 36
    versionCode = 704002
    versionName = "7.4.1-neon-r42"
    // Adding these public Android IDs does not enable FCM auto-registration.
    if (firebaseIds.all { it.isNotEmpty() }) {
      resValue("string","google_app_id",firebaseAppId)
      resValue("string","gcm_defaultSenderId",firebaseSenderId)
      resValue("string","project_id",firebaseProjectId)
      resValue("string","google_api_key",firebaseApiKey)
    }
  }
  signingConfigs {
    if (hasReleaseSigning) {
      create("edusentiaNeonRelease") {
        storeFile = file(releaseStore!!)
        storePassword = releaseStorePassword
        keyAlias = releaseKeyAlias
        keyPassword = releaseKeyPassword
      }
    }
  }
  buildFeatures { buildConfig = true }
  buildTypes {
    release {
      isMinifyEnabled = false
      if (hasReleaseSigning) signingConfig = signingConfigs.getByName("edusentiaNeonRelease")
    }
  }
}

dependencies {
  implementation("com.google.android.play:app-update:2.1.0")
  // WebKit 1.18.0, Core 1.20.0 and Messaging 26.0.3 require API 24.
  // Core 1.20.0 also requires compileSdk 37 and AGP 9.1. Recheck before upgrading.
  // Secure, origin-checked WebMessageListener for native Save As file handling.
  implementation("androidx.webkit:webkit:1.15.0")
  implementation("androidx.core:core:1.16.0")
  // 25.x retains Edusentia Android API 23 compatibility. Disabled until Firebase enrollment is verified.
  implementation("com.google.firebase:firebase-messaging:25.1.3")
}
