# Edusentia Enterprise Neon Edition for Android

This Android shell opens the live Neon Edition:

https://app.edusentia.com/

It uses a separate Android identity from the Supabase edition so both editions can be installed independently.

- Application ID: `app.edusentia.enterprise.neon`
- Minimum Android: API 23
- Target SDK: API 36

## Build

- Internal/installable package without production signing secrets: `gradle :app:assembleDebug`
- Production signed package when long-lived signing secrets are configured: `gradle :app:assembleRelease`

For public distribution, preserve one long-lived Android signing identity. Do not commit the keystore.


## Automatic Android updates

Edusentia has two update paths, distinguished by installation source:

- **Google Play installations:** Google Play In-App Updates (`com.google.android.play:app-update:2.1.0`), with the existing immediate/resume flow.
- **Direct APK installations from edusentia.com:** The native `NativeApkUpdater` checks `https://edusentia.com/downloads/android-update.json` when the app resumes, with a six-hour minimum retry interval. On Wi-Fi or Ethernet, a newer APK automatically downloads to app-private temporary storage. On mobile data, the user is asked before downloading. Once verified, the user can start the Android system installer. On Android 8 or newer, the user may need to grant Edusentia permission to install apps from that source before approving the update.

The updater checks the **exact first-party HTTPS URL**, package identity `app.edusentia.enterprise.neon`, strictly increasing integer version code, size and SHA-256 digest, and the pinned permanent signing certificate fingerprint before proposing an installation. Invalid or unreachable updates are never installed, and the web workspace remains usable. Files are shared only through a cache-scoped `FileProvider` URI.

The release automation generates the update manifest **from the verified production-signed APK**, publishes it alongside the APK and EXE in GitHub Releases, then copies the manifest and files to `edusentia.com` during the normal Cloudflare Pages deployment. The Pages deployment independently downloads its own update metadata and verifies it matches the released file byte-for-byte. The user-facing download button remains the first-party APK.

**Android security boundary:** This is automatic detection and verified Wi-Fi download, not unrestricted silent installation. The device owner must complete any required Android approval and installation steps. Compatible signed upgrades preserve existing app data. Google Play installations use the Play update flow instead.

**One-time transition:** Users of the older public v7.5.1 APK must manually install the first update-enabled release once, from the existing `edusentia.com` download page. The self-updater cannot run inside an APK that was built before the feature existed.

The app's active release target SDK is configured in `app/build.gradle.kts`; the README's earlier API 35 text may not reflect the current build. Never rotate the production signing key without a separate signed migration plan.

## Production in-place updater acceptance test

For a real device already running the permanent-signed Edusentia Neon v7.5.4 APK,
publish one newer production-signed version using the normal
`Publish Android APK and Windows EXE Downloads` workflow. A documentation-only
native change is sufficient to trigger a new package version because the
workflow assigns a newer `versionCode` from `GITHUB_RUN_NUMBER`.

Acceptance conditions:

1. The signed release workflow passes the Android updater contract tests and
   checks the **same pinned production signing certificate** as the installed APK.
2. The subsequent Edusentia public-site deployment confirms the exact manifest
   and APK SHA-256 on `https://edusentia.com/downloads/`.
3. On Wi-Fi/Ethernet, the already-installed app detects the higher version at
   its next eligible check (at least six hours after its preceding check),
   downloads the update, validates the archive and offers **Install update**.
4. On mobile data, the app offers **Download update** before using the connection.
5. The user approves Android's installer. After updating, the package version
   increases in Android App info and the existing app data remains available.

This is a controlled end-to-end test, **not** a silent-install feature. Never
rotate the APK signing key or uninstall the installed application to perform it.

## Automatic-only native APK updates

Edusentia deliberately has **no floating native Updates button, manual Check
now action, or account-specific update navigation**. The Android shell checks
for newer direct-install APK releases on Activity resume, but no more than once
every six hours. The throttle is persisted between app restarts.

The native updater silently checks trusted HTTPS metadata. On Wi-Fi or Ethernet,
a newer verified APK downloads automatically. On mobile data, Edusentia asks for
consent before downloading. APK size, SHA-256, package identity, increasing
version code, and the pinned production signing certificate must pass before the
standard **Install update** dialog can be shown. Android still requires its own
installation approval, and an eligible install-source permission may be needed.

The updater runs independently of the school login and dashboard, and it does
not need a visible update control. Users may continue using Edusentia when
offline or when no update is available. This removal requires a newer signed
APK installed over the existing one, since native Android controls cannot be
removed from an already installed binary by updating the website alone.

## Official domain rollout

Keep GitHub Pages online for existing Android clients. The release WebView uses
the official app host. Debug builds use staging. Users may need to sign in again
because browser storage belongs to each origin. Never copy cookies or tokens.

1. Verify the hosted save adapter on both origins before distributing the APK.
2. Use the permanent signing certificate and a version code above the live update
   manifest. Install over a previous production build on a physical Android device.
3. Test launch, MFA, links, uploads, PDF saves, notification consent and logout
   with synthetic records. Verify update delivery from the old app.
4. Publish only the tested binary after physical acceptance. For rollback keep
   both sites up and use a higher version code with the previous shell.
5. Before changing repository visibility, confirm old clients have migrated,
   Windows updates and public downloads work without public release access,
   and branch protection, deployment approvals and scanning remain available.
