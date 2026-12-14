# Native Android FCM consent, origin-restricted and inactive until approval

This is a stacked draft follow-up to receiver PR #299, independent of server enrollment PR #305 (stacked on academic reminder #298).

- A WebView main-frame `EdusentiaAndroidPush` listener exists **only** on `https://owusuduahephraim1.github.io/Edusentia-Enterprise-Neon-Edition/`; third-party frames cannot call it.
- No automatic permission request or FCM token registration occurs at installation, app startup or user login. The authenticated teacher must explicitly press **Enable on this device** in the Notifications workspace. Web client first checks the school-scoped `GET /api/smart-push/preferences` activation flag. Only when enabled does it request native permission.
- Android 13+ `POST_NOTIFICATIONS` is requested only after that click, and denial makes no backend enrollment. The FCM token is returned only to the trusted WebMessage origin's reply listener; the web client POSTs it to the existing authenticated, tenant-scoped Worker device endpoint. Neither browser localStorage nor native log stores the raw token.
- An explicit disable action revokes the authenticated session's server registration, then calls Firebase `deleteToken()` and disables auto-registration. If server revocation fails, the UI shows a retry warning and does **not** claim success.
- Native receiver stays explicitly OFF in manifest resources; server enrollment and delivery flags remain OFF in all environments. Native additions therefore are **not** live background messaging.
- This source does not contain a service-account key, Firebase OAuth credential, learner identity or scores. The Android package name and permanent release signing key are unchanged.

## Required before merging to main

1. Finish server-side device permission and migration checks in PR #305 and resolve dependency PR #298.
2. Verify actual Firebase project ownership, application ID, signing fingerprints and protected server credentials. The installed Firebase plugin's provider-native project actions are not available to this particular chat, and its installation alone does not attest the actual project.
3. Complete and test the opted-in device revocation path on logout, session rotation, tenant switch and teacher role change. Native FCM registration-token rotation must also re-register under an authenticated session without exposing the token.
4. Implement separate FCM HTTP v1 OAuth sender, fresh assigned-task recomputation, quiet hours, deduplication, active-tenant/role checks, bounded retry, device invalidation and protected staging secrets.
5. Test a real Android device in the foreground and background, including permission denied, no active session, app killed, network recovery and newly completed attendance/SBA.
6. Only then obtain owner-protected Android signed APK release acceptance. Merging native Android files triggers existing public installer workflows. **Do not merge this draft before those release conditions pass.**

No real Firebase message, APK publication, school record, Cloudflare Worker, Paystack or Neon tenant was changed by this draft.

Developed by Nana K IT Solutions Consult.
