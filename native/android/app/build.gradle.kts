plugins { id("com.android.application") }

val releaseStore = System.getenv("EDUSENTIA_NEON_ANDROID_KEYSTORE")
val releaseStorePassword = System.getenv("EDUSENTIA_NEON_ANDROID_KEYSTORE_PASSWORD")
val releaseKeyAlias = System.getenv("EDUSENTIA_NEON_ANDROID_KEY_ALIAS")
val releaseKeyPassword = System.getenv("EDUSENTIA_NEON_ANDROID_KEY_PASSWORD")
val hasReleaseSigning = !releaseStore.isNullOrBlank() && !releaseStorePassword.isNullOrBlank() && !releaseKeyAlias.isNullOrBlank() && !releaseKeyPassword.isNullOrBlank()

android {
  namespace = "app.edusentia.enterprise.neon"
  compileSdk = 36
  defaultConfig {
    applicationId = "app.edusentia.enterprise.neon"
    minSdk = 23
    targetSdk = 36
    versionCode = 704002
    versionName = "7.4.1-neon-r42"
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
  buildTypes {
    release {
      isMinifyEnabled = false
      if (hasReleaseSigning) signingConfig = signingConfigs.getByName("edusentiaNeonRelease")
    }
  }
}

dependencies {
  implementation("com.google.android.play:app-update:2.1.0")
  // Secure, origin-checked WebMessageListener for native Save As file handling.
  implementation("androidx.webkit:webkit:1.15.0")
  implementation("androidx.core:core:1.16.0")
  // 25.x retains Edusentia Android API 23 compatibility. Disabled until Firebase enrollment is verified.
  implementation("com.google.firebase:firebase-messaging:25.1.3")
}
