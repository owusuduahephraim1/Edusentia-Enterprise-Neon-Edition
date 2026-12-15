# Owner-controlled first physical-teacher notification pilot

**State:** engineering source only; production activation is OFF. No owner account identifiers, service-account keys, or FCM device tokens are committed to the repository.

## Safety baseline
- First signed Android acceptance: owner's production-certificate pilot v7.6.1, versionCode `705015`, SHA-256 `f08917a5d699113eecfd88266b98aed853b86b089353b6ecd5c4b8a45efb470f`.
- Owner-confirmed on-device: teacher login and Notifications panel work. Frontend-only #313/#314 deployed. A disabled status is *expected*, not an FCM failure.
- Production FCM sender is inactive, and Nipe's live school database has no 0110/0111/0112 notification migrations.
- Isolated Neon QA has 0110/0111/0112, with **zero** enrolled devices and **zero** delivery rows (read-back 14 Dec 2026).
- Main's three existing commercial/payment/frozen-source and environment-approval protections must remain active. Do not change Paystack pricing, checkout, webhook secrets, banking, tenant licences, or customer records.
- Previously serving Worker candidate was identified in the owner-protected audit as `ac9058cf-62d0-4569-b3f0-d5bb2fbbacc5`, and the live JS fingerprint `3fd5cd9c4c421ead386835c4086f6d6b9f0450f8633b2f7dd9dc45e5a5f51470` was independently reproducible then. **Recheck the actual live serving version before production work.**

## New mandatory per-teacher release gates

Even if all three `SMART_*` flags are unexpectedly `true`, device enrollment, academic-preview calls and outgoing FCM are denied unless both exact UUID selectors are populated:

- `SMART_PUSH_PILOT_TENANT_ID`: UUID of the approved school, as verified through the tenant identity service.
- `SMART_PUSH_PILOT_TEACHER_USER_ID`: UUID of the single enrolled, active, authorized teacher.

Both must match the authenticated session and the proof returned by `smart_push_revalidate`. Never pick a user from a nickname alone or copy secrets into a repository. The isolated QA database's school identity and the production school's identity are different, even when they share UI layouts.

## Phased protected release

1. **Source quality and frozen commerce.** Complete PR #315 synthetic PostgreSQL 17 checks, full Worker Quality Gate, current-serving source parity/Paystack unchanged, and Teacher Library checks. Resolve failures before any protected production release. The combined native PR #308 is still separate and protected.
2. **Staging authentication.** Provision a real *synthetic* QA class teacher via the signed-in/MFA verified school admin and authorized user-management workflow. The QA tenant has only a pending licence; do not bypass the paid-access gate or spoof activation. Use a properly isolated QA licence or a separate synthetic dedicated staging tenant approved through the existing onboarding/QA process. Never use real Nipe/FEC learners for QA.
3. **Staging demonstration.** Use only staging Worker, separate staging R2 bucket and QA Neon host, with `PAYSTACK_MODE=disabled`, `SMART_PUSH_DELIVERY_ENABLED=false`. Apply 0110/0111/0112 in order only with individual owner-protected schema approvals. Verify active teacher identity, two-way app auth, token storage (HMAC/AES-GCM), quiet hours, consent and revocation, real attendance/SBA completeness and ability to expire a session.
4. **Real Android pilot.** For the agreed real school/teacher, owner-protect all three schema upgrades and exact Worker release. Keep sending OFF first, enable **only** `SMART_REMINDERS_ENABLED` and `SMART_PUSH_DEVICE_ENROLLMENT_ENABLED` with both exact UUID allowlists and validated protected cryptographic secret; after owner device opts in, read back exactly one active grant and `deliveryEnabled:false`. No other school/device must enroll.
5. **Single allowed FCM delivery.** Verify Firebase project `edusentia-enterprise-neon`, permanent-signing identity, protected server OAuth service-account permission and `fcm.googleapis.com` egress. Independently confirm due academic tasks for the one teacher. Only then approve **`SMART_PUSH_DELIVERY_ENABLED=true`** for the short controlled pilot. Test genuine foreground, background, lock screen, network retry, school closures, all/partial/no attendance, SBA deadline, quiet hours, logout, revoked teacher, token rotation, duplicate prevention. Never change actual learner scores or attendance just to force an alert.
6. **Observe and revert.** Send no more than one attendance and one SBA category notification per opted-in device per Ghana day. Disable delivery immediately if authorization, wrong-tenant, duplicate, wrong-version, or commerce-regression anomalies occur. Stop new queue claims by setting `SMART_PUSH_DELIVERY_ENABLED=false`, then stop device enrollment; revoke pilot session's registered tokens via authorized RPC. Restore only a previously audited Worker version using existing owner-protected rollback, preserving payment state and without modifying existing school ledgers.
7. **Public Android release later.** Confirm a new signed APK shares Edusentia's original permanent signing certificate and increments versionCode strictly beyond `705015`. Never overwrite the owner's signed pilot with a debug APK or silently activate messaging for other schools.

## Acceptance proof

Collect timestamped GitHub protected workflow URLs, serving Worker UUID, exact source parity hash, staging schema/read-back, Android install version and signature, Nipe pilot app screenshot, single-token enrollment evidence (counts only), FCM accepted receipt (opaque ID only), Android visual notification receipt, newly completed-task absence of further sends, no tenant leakage, and rollback confirmation.

**No automatic work or sending occurs merely because this document or source PR was created.** All flags default OFF, and the owner-protected runtime and database rollout must pass first.

Developed by Nana K IT Solutions Consult.
