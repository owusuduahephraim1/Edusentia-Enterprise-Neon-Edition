# Edusentia Enterprise Neon Edition for Android

This Android shell opens the live Neon Edition:

https://owusuduahephraim1.github.io/Edusentia-Enterprise-Neon-Edition/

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


## Native update control

A compact **Updates** control is always visible near the lower-right corner
of the Android application, including inside class-teacher and administrator
dashboards. Tap it to open the native **Edusentia app updates** panel.

The panel shows the installed version, the current update-check/download state,
and the last check attempt. Choose **Check now** to bypass the six-hour
*automatic* check interval. This does not change the automatic schedule.
On Wi-Fi/Ethernet, verified downloads run automatically; mobile data needs
permission. During a download the compact native control displays progress.
After archive signature, package, size and SHA-256 verification, the system
offers **Install update**. Choosing Later retains an in-process ready-to-install
action from the Updates panel, without bypassing Android installation approval.

This control belongs to the signed native Android APK, not the school website.
An older installed APK cannot gain it through a website refresh; it must first
upgrade to a release containing this native feature.

### Upgrade transition for the native Updates button

The floating native Updates control ships in the next public signed Android
release built from this source revision. It cannot be added to an already
installed APK by a website deployment. Devices still on v7.5.4 can use the
existing six-hour automatic updater to install that new release. Once upgraded,
users can tap the Updates control to manually check immediately and view status.

## Floating native Updates control visibility

The temporary Updates pill appears only on the unauthenticated Edusentia
sign-in screen. It disappears automatically when a teacher, administrator or
other user enters the authenticated workspace, including when the web app
switches views without a full reload. The Android shell watches only the
existing page visibility flags for `authView` and `appShell` through an
HTTPS origin-restricted, main-frame-only WebMessage listener. It does **not**
observe passwords or user details.

After the user starts a manual **Check now**, the pill disappears when the
check returns a final result (such as Up to date, Update available, Ready to
install, or Check failed). The native status dialog can still show the result
until the user closes it. Hiding the pill does not disable the independent
six-hour automatic APK checks, verification or Android installation prompts.
The pill may be offered again on sign-in after a fresh app launch if the
manual check was not already completed in that process.
