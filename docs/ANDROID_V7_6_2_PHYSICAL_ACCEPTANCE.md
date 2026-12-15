# Edusentia Android v7.6.2: signed private candidate and physical-device acceptance

**Status: PRIVATE TEST ONLY. The public Android package remains v7.5.14 until owner acceptance.**
The existing Windows v7.6.0 EXE/MSI are unchanged.

## Release identity and non-negotiable safeguards

- Repository: `owusuduahephraim1/Edusentia-Enterprise-Neon-Edition`.
- Application ID: `app.edusentia.enterprise.neon`.
- Candidate version name: **7.6.2**; Android version code: **706002**. Previously published 7.5.14 was code 705014; earlier private Smart Push v7.6.1 pilot was code 705015.
- APK signing certificate SHA-256: `7B85FC220ACF4C96532B90DE72B3B05D85266696EDB0E9E3BBBF52CEAF334D8C`. **Do not create or rotate signing keys.** Only the original GitHub-protected keystore may sign.
- Real Firebase Android app: project `edusentia-enterprise-neon`; package ID above. Public Android application IDs come from a protected GitHub secret. Google service-account JSON/server keys must not be packaged or stored in this PR or APK.
- Firebase auto-registration and Analytics remain OFF by default. Receiver is enabled in the production-signed **candidate only**, with explicit authenticated user opt-in and server-side MFA/school licence/guardian-link controls.
- **DO NOT** merge the native PR or publish an APK, GitHub latest release, Pages download, production update manifest, or Google Play build before physical receipt acceptance. Legacy auto-publishers must be disabled by separate safety PR #331 before the native PR can ever merge.
- The public website's v7.5.14 APK, SHA-256 update manifest and existing Windows binaries remain unchanged during this candidate build.

## Build and private distribution

1. Inspect source and tests in PR #332. Approve the protected `paystack-live-verification` environment review for the **PRIVATE** candidate build only.
2. Wait for the workflow `Edusentia Android 7.6.2 permanent-signed physical acceptance (PRIVATE)` to finish successfully. Check package ID, version name/code, exact pinned signing certificate, Firebase client project ID and SHA-256.
3. Download the PRIVATE workflow artifact `edusentia-android-v7-6-2-permanent-signed-private-acceptance`. Its contents include the signed APK, checksums and acceptance-provenance.json. The artifact is not a public release and must not be published as an OTA update.
4. Check APK checksum against the included SHA256SUMS.txt. Install over the existing, same-certificate Edusentia Android app. **Do not uninstall, clear data or change devices unless a normal rollback plan is approved.**
5. Android Settings → Apps → Edusentia → App info confirms v7.6.2. Reopen Edusentia and confirm the existing school login/profile and student/teacher workspaces remain intact.

## Required genuine physical-device checks

These require a real handset, real authorized accounts and genuine existing academic events. Emulators and synthetic event records are not substitutes.

| Test | Expected acceptance evidence |
|---|---|
| Upgrade continuity | Android confirms v7.6.2 installed over v7.5.14/accepted prior pilot, same package; existing app data, MFA and workspaces preserved. |
| Native consent | Nipe teacher signs in with MFA, Notifications shows consent and previously saved preferences; Android permission is requested only by an explicit tap. |
| Teacher FCM | Genuine due attendance/incomplete SBA message reaches the phone in background or locked state outside 20:00–06:00 quiet hours (Ghana). No learner name, score or sensitive identifier appears. |
| Parent FCM | A **genuinely verified** parent_guardian account linked to their own child with opt-in and MFA receives a real report-publication/attendance/fee/school event; message on locked phone is only a generic Edusentia update. |
| In-app access and isolation | Parent sees only their own linked children's events after authentication. No sibling/other-school event leaks when switching account/school. |
| Foreground/background/reboot | Device handles notification in foreground and background after reopening or restarting. Notification tap opens trusted Edusentia application. |
| Opt-out/permission denial | Explicit disable revokes server enrollment and stops further sends. Android denied permission has no misleading success. |
| Quiet hours | No notification displayed during configured quiet hours, and deadline rules remain enforced. |
| Non-push workflows | Attendance marking, SBA score entry, reports, PDF downloads, school/admin independently authenticated sessions and Paystack remain operational. |

Provide dated device screenshots showing version and generic notification receipt, plus redacted production delivery-ledger evidence. Do not post student names, guardian email/phone, FCM tokens, service-account JSON, passwords or private keys in GitHub or ChatGPT.

## Before any public promotion

- Owner must explicitly accept the **exact APK SHA-256** from the device-tested artifact, the underlying source commit, v7.6.2 build identity, certificate and test evidence.
- Production website release must publish **exactly the same signed bytes** accepted on the device. Rebuilding creates a different artifact and requires renewed physical acceptance.
- Verify official GitHub Release asset, updater JSON and `edusentia.com/downloads/` APK SHA-256 all match accepted artifact before claiming public completion.
- Keep existing Paystack Live Worker, Neon tenants, future-school template and Windows native downloads unchanged. On failure, retain public v7.5.14 and debug privately; do not silently release a different APK.

## Scope and current limitations

Server-side family notification infrastructure is live and system-wide (protected run #10). This does not imply a real guardian is already enrolled or that a parent device has received anything. Nipe's 13 recorded guardian links initially had no verified parent accounts. Real parent onboarding and consent are necessary for genuine parent acceptance. The current signed APK build does not itself generate, simulate or send reminders.
