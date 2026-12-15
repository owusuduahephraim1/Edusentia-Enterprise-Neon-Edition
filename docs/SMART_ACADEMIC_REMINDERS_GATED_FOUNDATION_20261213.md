# Edusentia Smart Academic Reminders: controlled release foundation

## Current scope (source-only; no tenant migration or live background pushes)

This is a **safe, additive** extension to the existing Notifications workspace, not a competing inbox. The first protected opt-in is a read-only live **Needs attention** panel, limited to signed-in class and subject teachers and based on their own school database.

### Detection

- **Attendance:** assigned main class teacher only; one task per active class and term if the current Accra calendar day is a weekday in the term, has active enrolments, is not a school closure, and has no attendance register containing actual entries. Missing or empty marks are **unmarked**, never absent. The prompt is visible during the school day; the default due threshold is **15:00 Africa/Accra**.
- **SBA:** only an explicitly active/approved SBA entry scope with a canonical component score already saved, at least one missing required component among active enrolled students, and a status that is neither submitted nor approved. Access uses the existing school assignment predicate \`can_score_class_subject_scope\`. Tasks are visible as incomplete; the default due threshold for alerting is 24 hours after the last saved mark.
- No learner names, scores, emails, or student identifiers appear in reminder payloads.
- The UI refreshes on each Notification Centre visit. Completion removes the task at the next read, because no stale reminders are created.

### Synthetic weekday and weekend verification

The GitHub QA workflow installs the genuine, unchanged migration in a disposable PostgreSQL 17 service, then generates separate `_weekday_test()` and `_weekend_test()` function copies with controlled dates and a 16:00 school-day time. These names and synthetic clock overrides never appear in the tenant migration or production Worker. The acceptance test checks unmarked, partial, complete attendance, weekend suppression, closure suppression, canonical required SBA completeness, optional components, submitted batches, and cross-tenant isolation on every run, including Sundays.

### Installation and deployment gates

1. Merge only after ordinary automated Node/Worker/Pages checks pass. This source commit MUST NOT be treated as a production migration.
2. Apply \`database/reference-compat/0110_smart_reminder_preview.sql\` to a clean **synthetic** PostgreSQL 17 tenant with 0086 closures and 0100 SBA foundations installed. Verify class and subject teacher role isolation, term/closure boundaries, empty attendance, partial and submitted SBA, and no writes. The schema installer now has an explicit `SMART_REMINDERS_SCHEMA_RELEASE_APPROVED=true` gate, which remains unset by default. Only activate it after the dedicated synthetic integration tests and protected owner approval.
3. Obtain protected approval for a **read-only pilot tenant migration**, using an authorized owner-controlled migration workflow. Do not change production school marks, attendance or permissions.
4. Only then configure \`SMART_REMINDERS_ENABLED=true\` through a reviewed production Worker release; the repository default and staging default are \`false\`. Unknown/missing migration must never produce fake "all complete" signals.
5. Measure query performance and add per-school schedule preferences (school timezone, teaching calendar, reminder time and quiet hours) before widening deployment.

### Native background Android notifications (next guarded phase)

The existing installed Android APK is a WebView shell. It has no configured Firebase Cloud Messaging project, no Android push token binding, and no POST_NOTIFICATIONS approval flow. The existing Cloudflare scheduled dispatcher sends email, **not mobile push**. Do not claim WhatsApp-style push is live from this change.

Before production Android push:
- Register package \`app.edusentia.enterprise.neon\` in a dedicated Firebase project and configure native Firebase app ID, project ID, sender ID and API key through protected build settings. Never commit service-account private keys or token exports.
- Add Firebase MessagingService / notification channels / Android 13+ runtime permission and safe notification-to-workspace navigation. Request user opt-in after sign-in; no forced notification permission.
- Implement origin-restricted Android WebMessage bridge and server-authenticated, tenant+user-bound token registration. Revoke tokens on logout, role removal or school change; handle rotation and invalid-token retirement.
- Encrypt tokens at rest, never include marks or learner PII in push payloads, enforce role+license on send, and dispatch only after fresh DB checks. Dedupe and rate-limit (e.g. once per task per day) with quiet hours.
- Use FCM HTTP v1 OAuth2 credentials stored only in protected Cloudflare secrets; background delivery is best-effort, not guaranteed to the second. Do not send push messages without verifying the serving Worker version and real signed APK.
- Release the new APK via the existing long-lived signing certificate and SHA-256-verified download/update chain; do not rotate signing identity or break existing Windows installers.

**Non-goals:** no real school data mutations, no real emails, no new paid cloud resources, no Firebase initialization with guessed configuration, no modification to the Supabase reference implementation.
