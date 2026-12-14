# Edusentia Smart Notifications: FCM HTTP v1 protected sender

## State and scope

This is a third **draft** development layer, stacked on [teacher-only encrypted device enrollment PR #305](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/305), which depends on [academic reminder PR #298](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/298). The Android receiver and explicit permissions are independently protected in PRs #299 and #306.

The connected ChatGPT Firebase plugin is installed, but Firebase project-management and Cloud Messaging actions are **not exposed to this chat**. This branch uses NO actual Firebase project, device, service-account credential or cloud messages. Tests use an ephemeral RSA key, synthetic device identifiers, mocked HTTP responses and disposable PostgreSQL 17 tables only.

## Implemented

- **Server-only OAuth2:** validates an exact `FIREBASE_FCM_PROJECT_ID` and Worker secret `FIREBASE_FCM_SERVICE_ACCOUNT_JSON` for the same project; signs an RS256 JWT with `https://www.googleapis.com/auth/firebase.messaging` and fixed `https://oauth2.googleapis.com/token` audience. The FCM endpoint is fixed to `https://fcm.googleapis.com/v1/projects/<validated-project>/messages:send`. The raw account key, OAuth token and Firebase registration token NEVER belong in frontend or Android APK, repository, logs or CI.
- **Privacy-first FCM message:** data-only `{v:'1',category:'attendance'|'sba'}` with one-hour TTL. No learner names, marks, school name, classroom, user email or external URL appears in a notification. Live Android receipt and killed/background behavior are still untested.
- **Optional scheduled sender:** dedicated to Cloudflare cron, separate from existing email, backup and Paystack. Checks all three independent opt-ins, the master school licence state, valid active tenant, teacher membership and unexpired session. FCM tokens are decrypted only inside the protected Worker, never exposed through API routes.
- **Durable, revocable queue:** owner-gated `0112_smart_push_fcm_dispatch.sql` queues only due tasks from the existing `public.smart_reminder_preview()`. It respects role/tenant/school/session, quiet hours (including overnight), category opt-out and a same-day de-duplication key. It revalidates the exact task, role and active session **immediately before FCM POST**, then records the result with bounded retries and lease ownership. No generation or mutation of attendance/SBA marks.
- **Deployment disabled by default:** `SMART_REMINDERS_ENABLED=false`, `SMART_PUSH_DEVICE_ENROLLMENT_ENABLED=false`, `SMART_PUSH_DELIVERY_ENABLED=false`; the new SQL requires distinct per-run `SMART_PUSH_DELIVERY_SCHEMA_RELEASE_APPROVED=true` *and* prior 0110/0111 migrations. A successful build or source merge cannot implicitly activate it.
- **Synthetic tests:** actual PostgreSQL 17 queue checks for duplicate suppression, no-send quiet hours, stale/revoked sessions, role changes and correctly held leases. Local OAuth JWT signature verification and HTTP v1 envelope assertions use only generated QA secrets and network stubs.

## Operational acceptance gates before any commercial rollout

1. Firebase account owner verifies project ID, package name `app.edusentia.enterprise.neon`, existing production Android signing SHA-256, Cloud Messaging v1 enablement, provider IAM and correct Firebase service account. Supply secrets only via the protected GitHub/Cloudflare secret channel, NEVER into an APK, chat, repository or Actions logs.
2. Resolve the independent protected commercial Worker source attestation blocking PR #298. Do not rewrite or bypass frozen Paystack source or disable GitHub approval protections.
3. Approve 0110, 0111, 0112 schema migrations only for a properly isolated synthetic pilot first; verify grants and no cross-tenant/cross-user exposure; then follow the separate owner-protected live tenant rollout. No migrations here were applied to Nipe, FEC or other schools.
4. Verify the signed Android receiver and permission UI on real hardware, plus registration-token rotation and revocation on logout, school switch and role reassignment. Reject requests from a non-main-frame origin or an unauthenticated session.
5. Demonstrate a live FCM data message arrives on a test Android handset in the foreground, background, and after app restart, with permission denied, network disconnection, completed register, partial attendance and complete/approved SBA scenarios. Check lock-screen privacy, quiet hours, time zones, and duplicate prevention.
6. Perform protected release gates: main source hash, exact Worker 100% version, release rollback, tested Android signing identity, version/SHA-256 manifest and controlled pilot. Maintain production operations until all gates pass.

## References

Google official: [FCM HTTP v1 sending](https://firebase.google.com/docs/cloud-messaging/send/v1-api); [FCM REST API](https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages/send); [Google service-account OAuth2](https://developers.google.com/identity/protocols/oauth2/service-account).

**No live Firebase message, real payment, Cloudflare deployment, Neon schema write or student record change was performed by this branch.**

Developed by Nana K IT Solutions Consult.
