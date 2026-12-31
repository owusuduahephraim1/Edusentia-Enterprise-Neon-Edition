# Edusentia Enterprise Neon Edition for Windows

This Tauri 2 desktop shell packages the live Neon Edition at:

https://app.edusentia.com/

It is intentionally a separate native identity from the Supabase edition.

## Installer formats

`npm install && npm run build` produces:

- Windows Installer (.msi)
- NSIS Setup (.exe)

The installer uses Microsoft WebView2. Hosted application updates continue through the Neon Edition GitHub Pages/PWA consistency mechanism, so the Windows installer only needs to change when the native shell itself changes.

## Identity

- Product: Edusentia Enterprise Neon Edition
- Windows identifier: app.edusentia.enterprise.neon
- Application data/install identity is separate from the Supabase native package.

## Signing

Unsigned MSI/EXE packages are suitable for internal installation/testing but Windows may show a SmartScreen warning. For public distribution, sign the executable and installers with a long-lived Authenticode certificate and preserve that identity for future updates.


## Automatic native-shell updates

Only updater-enabled Windows releases use the Tauri v2 updater. A release build checks `https://edusentia.com/downloads/windows/latest.json`, verifies the downloaded installer with the permanent Tauri updater public key, downloads the update, and installs it in passive mode. The private updater key never belongs in the repository.

The first updater-enabled build must be installed once. After that, later signed native Windows releases can update the installed application automatically.

## Windows browser verification fallback

Cloudflare Turnstile has limited compatibility with some embedded WebView2 contexts. The native shell now opens the official `app.edusentia.com` origin with the regular production API and provides an explicit *Open secure browser workspace* command if WebView2 cannot deliver a genuine Turnstile token. This opens the system's normal browser. It does **not** transfer an authenticated session into the EXE, bypass Turnstile, or expose credentials in a URL. A user can also install `app.edusentia.com` as an Edge browser application for a standalone desktop-style window.

## Windows production sign-in architecture (11 December 2026)

The verified production Windows installation opens `https://app.edusentia.com/` in Chrome or Microsoft Edge standalone app mode (fixed trusted browser executable and HTTPS URL). This avoids Cloudflare Turnstile's unsupported/limited embedded WebView2 login context. The NSIS package is a real Windows installer, but the workspace is **browser-backed**, not an independent native WebView2 authentication client. No credentials, session cookies, verification tokens, or MFA codes are copied between browser contexts.

The app updates its website content through the normal hosted deployment. Native launcher changes require a newer verified installer, with checksum and real-device user acceptance before calling the Windows release fully verified. Do not claim the old v7.5.12 WebView2 experience is fixed. Retain ordinary Chrome/Edge web sign-in, MFA, Siteverify, Android application and data protection unchanged.

## Permanent Windows EXE versus browser account isolation (13 December 2026)

**Root cause:** Chrome and Edge `--app=https://app.edusentia.com/` without an explicit `--user-data-dir` inherited the user's normal Chrome or Edge browser profile. Both the desktop EXE and browser then accessed the same `__Host-edusentia_session` cookie. A School System Administrator login in the ordinary browser replaced the Class Teacher's active EXE cookie and changed the EXE workspace, even though the Neon database supports multiple independent server sessions.

**Permanent native-only correction:** Every Windows EXE launch passes a stable, private, per-Windows-user `--user-data-dir` inside:

`%LOCALAPPDATA%\\Nana K IT Solutions Consult\\Edusentia Enterprise Neon Edition\\IsolatedBrowserProfiles\\Chrome`

or `...\\Edge` for Edge. The EXE browser profile is separate from the user's regular Chrome and Edge accounts, settings, cookies, local storage, service workers and MFA state, and persists across subsequent EXE installer upgrades. All class teachers, subject teachers, school admins, principals, super admins, schools and future tenants use the same isolation design. The app uses the official production HTTPS domain, so neither the API Worker, Neon login database nor Paystack Live must change.

The native launcher must **not** launch without this directory: when `LOCALAPPDATA` is unavailable/unwritable, or no supported browser can be started safely, it returns to the existing independent Tauri WebView2 fallback rather than silently using the Windows default browser profile. WebView2's Cloudflare Turnstile challenge may still be unsupported. The explicit *Open secure browser workspace* recovery action also retries the isolated Chrome/Edge launcher and never silently shares the system browser profile.

**Migration:** Previously installed v7.5.x EXEs remain vulnerable until the user installs the **newly built Windows EXE**. Browser-backed sessions in the old default Chrome profile are not silently imported into the new isolated profile. Users sign in once within the updated app and then keep that independent session. The administrator's existing normal-browser session is preserved.

**Same-profile limitation:** Two normal browser tabs/windows in the **same Chrome/Edge browser profile** still deliberately share website cookies. Likewise, two launches of the installed EXE on the **same Windows account** use its own single isolated browser profile. For simultaneous different accounts in regular browsers, use separate Chrome/Edge browser profiles or separate browsers. This limitation does not affect the requested EXE-versus-normal-browser isolation.

**Functional acceptance (real Windows machine):**

1. Upgrade the Windows NSIS EXE to a release containing the new isolated-profile code. Verify the published EXE checksum and installer source revision.
2. Launch the installed Edusentia app, authenticate as a genuine Class Teacher at the chosen school, and open attendance/SBA.
3. Leave the EXE signed in, then open regular Chrome/Edge with the user's normal profile and authenticate as School System Administrator at the **same school**.
4. Return to the EXE and refresh multiple workspaces. The original Class Teacher identity/role must remain unchanged, and attendance and marks must respect that teacher's permissions.
5. Sign out of the administrator's normal-browser session. The EXE Class Teacher session must still work. Sign out of the EXE. The normal browser System Admin session (if still signed in) must remain valid.
6. Repeat with different school tenants and a principal/subject teacher where practical. Test Chrome and Edge fallback, native device upgrades, and the Turnstile/MFA login flows. Do not create or modify real learner data solely to prove session isolation.

**Security and operations:** Browser profile isolation controls client-side cookie collisions, not server session revocation policy. Existing independent Neon session records, MFA, secure cookie settings, school tenant isolation, teacher attendance permissions, Paystack Live safeguards and all protected release gates remain in force. No production Worker or Neon migration is required.

Developed by Nana K IT Solutions Consult.


## Native WebView2 preview rebuilt from the November 20 installer foundation (13 December 2026)

This is a parallel Windows native preview, not an automatic replacement for the accepted v7.5.14 Chrome/Edge-backed Windows installer.

### Uploaded archive verification

Edusentia_Neon_Updated_Native_Installers_2026-11-20.zip contains:
- Windows/Edusentia-Enterprise-Neon-Setup-x64.exe, 2,536,265 bytes, SHA-256 24e3df1d2865b92f1d83730a6ce26f88d54b87699f10baec17da5a086dabc8b4.
- Windows/Edusentia-Enterprise-Neon-Windows-x64.msi, 3,735,552 bytes, SHA-256 95e2a45bae70b87aafd63c52293adb8d7d548f8c89f3c2c2cb2e8b287ea6334b.
- Windows/SHA256SUMS-WINDOWS.txt with both independently matched hashes.
The EXE is an NSIS installer, and the MSI reports WiX 3.14.1.8722 as its creator, x64 architecture, and the Edusentia product title. Neither binary contains editable native source files. Neither binary was executed or trusted to modify the current app.
The original native project source remains in GitHub (commit 84d08bf2c2dfb8cbcc0c88550cc37812c20b341c), including the 67-percent desktop zoom, automatic initial sizing and Tauri WebView2 application window.

### Preview design and guarantees

- Restore Tauri WebView2 as the first visible app window, with approved remote origin app.edusentia.com and retained native Save As, messaging and download handlers.
- Use an explicit stable WebView2 dataDirectory named NativeWebView2Session, isolated from Chrome, Edge, the current browser-backed EXE and all ordinary browser profiles.
- Preserve genuine Cloudflare Turnstile, server-side Siteverify and MFA. On unsupported WebView2 login, a user-requested recovery button opens an isolated Chrome/Edge application profile. No credentials, tokens, cookies or MFA codes move between the two environments.
- Adjust native zoom on Windows resize and DPI changes within the established 0.55–0.67 range to preserve desktop usability on smaller devices.
- Prevent logs from disclosing download URLs and selected local file paths.
- No production Worker, Neon, school, Paystack, R2, public website or Android change.

### Packaging and acceptance

The Windows-only PR workflow produces a separate Native Preview EXE and MSI with a preview identifier and product name so the candidate can be installed alongside stable v7.5.14. Stable is not replaced until a native Windows login test is accepted.

Physical Windows test: install preview, confirm an actual Tauri window opens (not Chrome app mode), log in as Class Teacher through a legitimate Turnstile challenge, and confirm the class-teacher role persists when the School System Administrator signs in separately in a normal browser.
Test attendance and SBA navigation, PDFs, Save As, printing, resizing, maximize/restore, a second monitor/high DPI, and in-app messaging links. If WebView2 Turnstile is unsupported, test the isolated browser recovery and report native login as not accepted; do not bypass Turnstile or copy a session.

Only after those real-device checks pass should the preview be promoted to the public installer channel. CI tests and successful packaging alone do not prove WebView2 interactive login will work.

Developed by Nana K IT Solutions Consult.
