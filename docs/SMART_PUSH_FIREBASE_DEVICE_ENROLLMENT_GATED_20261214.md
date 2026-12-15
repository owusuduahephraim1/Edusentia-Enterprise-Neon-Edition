# Edusentia Firebase smart notifications: protected device enrollment

This is a **stacked, source-only follow-up to draft PR #298**. It is not a production Android push activation, a new Firebase project, or a user/teacher data migration.

## Implementation added

- Worker device API: `POST /api/smart-push/device` for explicit opt-in, `DELETE /api/smart-push/device` for session-only revocation (including all device entries for that session), and `GET /api/smart-push/preferences` returning counts only.
- The existing school session and tenant routing are authoritative. No `tenantId`, `userId` or role is accepted from the device. Only `class_teacher` and `subject_teacher` can register. The user's active-school licence gate and temporary-password gate run **before** reaching these endpoints.
- Only a device-generated UUID and explicit `consent:true` may enroll. A Worker-only protected base64url 32-byte `SMART_PUSH_TOKEN_CRYPTO_KEY_B64` encrypts token bytes using AES-256-GCM with authenticated tenant+user+session+device context, plus HMAC-SHA256 for token/device lookups. No raw token or service-account key is returned, logged or embedded in Android resources.
- PostgreSQL 17 `0111_smart_push_optin_devices.sql` adds isolated school device records and restricted SECURITY DEFINER RPCs. Worker cannot directly SELECT or UPDATE the encrypted-token table. The RPC supports rotation, scoped revocation and safe preference counts.
- **All three activation gates remain disabled:** `SMART_REMINDERS_ENABLED=false`, `SMART_PUSH_DEVICE_ENROLLMENT_ENABLED=false`, `SMART_PUSH_DELIVERY_ENABLED=false` in both production source and staging source. The schema requires the separate owner-protected `SMART_PUSH_DEVICE_SCHEMA_RELEASE_APPROVED=true` **and** successful installation of read-only reminder function 0110. No default tenant schema installer will add 0111 without this authorization.
- Dedicated disposable PostgreSQL 17 test and Worker TypeScript checks. Synthetic keys, simulated device fingerprints and fake tenants only.

## Firebase connected vs project verification

A Firebase plugin installation is visible in ChatGPT's plugin directory. This chat does **not** have provider-native Firebase project-list or Cloud Messaging administration actions exposed. Plugin installation alone cannot attest a particular Firebase project's Android package `app.edusentia.enterprise.neon`, sender ID, signing certificate, Firebase IAM role, or its service-account OAuth2 scope. Do not treat installed-plugin status as service readiness.

## Further work before a real on-device acceptance test

1. Verify the exact Firebase project, Android app registration, permanent signing SHA-256 fingerprint and four non-secret Android build identifiers, without ever putting a service-account key in the Android APK.
2. Implement the native, origin-restricted, user-initiated Android permission/consent bridge in separate draft PR #299. Register the returned device token only through the authenticated Worker endpoint. Revoke on logout, account switch, token rotation and role removal.
3. Implement a **separate** Cloudflare scheduled FCM HTTP v1 OAuth2 sender with a protected service-account credential, authentic active-teacher and tenant/school checks, current reminder recomputation, quiet hours, deduplication and retry. The existing email notification dispatcher must not be repurposed.
4. Test genuine Android background delivery under denied permission, disabled notification preference, incomplete vs fully marked attendance, incomplete vs approved SBA, and switch to another tenant, before any owner-protected production activation.
5. Resolve the separate frozen Paystack/applicant source attestation on PR #298. A synthetic pass is not permission to rewrite or bypass the immutable commercial release baseline.

**No service account or live device push has been used. No production Worker, Android binary, Neon tenant, Paystack account or school record was modified by this source-only PR.**

Developed by Nana K IT Solutions Consult.
