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

The verified production Windows installation opens `https://app.edusentia.com/` in Chrome or Microsoft Edge standalone app mode (fixed trusted program-file executable and fixed HTTPS URL) on launch. This avoids Cloudflare Turnstile's unsupported/limited embedded WebView2 login context. The NSIS installer is a real Windows installation package, but the operational workspace is **browser-backed** and requires an installed Chrome or Edge (or a supported default browser fallback); it is not an independently authenticated embedded WebView2 client. If Edge is unavailable at the standard installation locations, the launcher opens the official site in Windows' default browser. No credentials, session cookies, verification tokens, or MFA codes are transferred. The previous Tauri WebView2 startup remains only a last-resort fallback if the system cannot launch any browser.

The app updates its website content through the normal hosted deployment. Native launcher changes require a newer verified installer, with checksum and real-device user acceptance before calling the Windows release fully verified. Do not claim the old v7.5.12 WebView2 experience is fixed. Retain ordinary Chrome/Edge web sign-in, MFA, Siteverify, Android application and data protection unchanged.
