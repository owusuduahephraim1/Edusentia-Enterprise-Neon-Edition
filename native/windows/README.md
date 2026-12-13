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

Production-signed Windows releases use the Tauri v2 updater. A release build checks the repository's latest `latest.json`, verifies the downloaded installer with the permanent Tauri updater public key, downloads the update, and installs it in passive mode. The private updater key never belongs in the repository.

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
