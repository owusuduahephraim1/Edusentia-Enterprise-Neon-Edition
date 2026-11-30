# Public Android and Windows downloads

Edusentia includes separate native wrappers for Android and Windows. The Android APK and Windows setup EXE are genuine installers, not PWA shortcuts or browser links.

## Source and release

- Android: `native/android/`. Every public APK is signed with the permanent Neon Android key; its SHA-256 signing certificate is checked before and after compiling.
- Windows: `native/windows/`. Tauri builds the Windows x64 NSIS installer as `Edusentia-Enterprise-Neon-Setup-x64.exe`.
- Workflow: `.github/workflows/publish-public-installers.yml` builds both on GitHub-hosted runners and publishes files only if both builds and their verifications succeed.
- Distribution: the GitHub Releases `latest/download/` URLs provide actual binary downloads. A release also publishes `SHA256SUMS.txt` for integrity checks.
- A workflow run must finish successfully and expose a public GitHub Release before links should appear on the Edusentia marketing website.

## Security and support

- **Android:** Never publish an APK with debug signing or a different production certificate. Android may ask the user to approve an installation from a browser/downloads folder. Users who previously installed a debug-signed APK must uninstall it before installing the permanent-signed edition. Future directly installed APK versions require manual updates, using the same permanent key.
- **Windows:** The initial public NSIS EXE has no trusted Microsoft Authenticode signature. It is a real Windows installer but Windows Defender SmartScreen can show an unverified publisher warning. Do not imply that it is code-signed; a trusted Windows certificate is needed to eliminate that limitation.
- Both native applications load the live hosted Edusentia Neon web platform. They do not include school data and require an internet connection for ordinary school operations.
- The existing **Open Platform** browser link must remain available as an alternative on the homepage.
- If publishing fails or releases are missing, keep downloads disabled or unadvertised. Never provide a fake APK/EXE link.

## Official asset names

- `Edusentia-Enterprise-Neon-Android.apk`
- `Edusentia-Enterprise-Neon-Setup-x64.exe`
- `SHA256SUMS.txt`

Release workflows use GitHub Secrets for the Android keystore; keystores and passwords are never stored in this repository.
