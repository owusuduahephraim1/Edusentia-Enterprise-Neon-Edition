# Neon native signing and update continuity

The Neon Edition intentionally has signing identities separate from the Supabase edition.

## Signing identities

The website only needs EDUSENTIA_NEON_TAURI_UPDATER_PUBLIC_KEY. Keep the password-protected Windows updater key and passphrase outside repository-wide secrets. Back up the encrypted key offline and store the password separately. Never replace an existing identity without an explicit client migration plan.

Android production identity:
- EDUSENTIA_NEON_ANDROID_KEYSTORE_BASE64
- EDUSENTIA_NEON_ANDROID_KEYSTORE_PASSWORD
- EDUSENTIA_NEON_ANDROID_KEY_ALIAS
- EDUSENTIA_NEON_ANDROID_KEY_PASSWORD

Never commit the private updater key, Android keystore, or their passwords.

## Release behavior

The legacy native publisher is diagnostic only. The Windows 7.6.0 workflow does not enable the Tauri updater. Existing users need a one-time installation of an accepted updater-enabled build.

### Neon updater public identity

Key ID `4D825416C997E9BE`. The SHA-256 digest of the trimmed ASCII public-key value is `5bc1fea0b46215501c1dfc918cdf7ad8b6880af1c33bd78d231be8bfdf9432df`. The protected website environment holds the public value. The release client must embed the same value. Authentication of the Windows publisher remains a separate requirement. Never use a disposable test key for a public release.

### Windows update promotion

1. Build with the existing Tauri public key and EDUSENTIA_NEON_ENABLE_NATIVE_UPDATER=1. Use a new version above 7.6.0. Check the actual installed version, certificate, application login, document saves and a signed upgrade on a Windows device. Keep the old downloads available.
2. Apply trusted, timestamped Authenticode signatures to both installers before generating their final Tauri signatures. Verify those exact signed bytes on a Windows test device. Stage both accepted installers (NSIS and MSI) and their matching .sig files as GitHub release assets under native-vVERSION. Mark this release as non-latest so it cannot replace the public Android and Windows bundle.
3. Set EDUSENTIA_NEON_TAURI_UPDATER_PUBLIC_KEY in the protected website environment to the same base64 public key embedded in the client. The private key is never needed by the website.
4. Append an entry with version, sha256 (NSIS) msi_sha256 (MSI) and publisher_sha256 (the SHA-256 fingerprint of the signing certificate), all in lowercase hex, to scripts/windows-releases.json in a reviewed change. Keep older entries for clients holding a previous manifest. An empty list leaves the feed unpublished. Both formats must pass verification. A client without an installer type receives no generic fallback. Each website build independently verifies each approved binary and its Tauri signature before staging it.
5. Check the production manifest and installer verification job. For rollback restore the last known-good site deployment. Clients already upgraded need a higher signed corrective version. Never reuse a version or disable signature verification.

Normal web application changes do not need a native release because the Windows and Android shells load the continuously synchronized hosted Neon application.

## Important first production transition

The currently shared test APK is debug-signed. A permanent production-signed APK cannot update that debug package in place. Test installations must be uninstalled once before installing the first permanent production-signed Neon APK. From that point forward, keeping the same permanent Android signing identity allows normal upgrades.


## Pinned permanent Android production certificate

The permanent Neon Android application identity is pinned by certificate fingerprint so CI refuses to publish an APK signed by an unexpected key.

- Package: `app.edusentia.enterprise.neon`
- Certificate SHA-256: `7B:85:FC:22:0A:CF:4C:96:53:2B:90:DE:72:B3:B0:5D:85:26:66:96:ED:B0:E9:E3:BB:BF:52:CE:AF:33:4D:8C`

The dedicated `publish-signed-android.yml` workflow builds the production APK and Play AAB independently of the Windows signing channel. It hard-fails if any Android signing secret is absent or if the supplied keystore certificate does not match this pinned identity.
