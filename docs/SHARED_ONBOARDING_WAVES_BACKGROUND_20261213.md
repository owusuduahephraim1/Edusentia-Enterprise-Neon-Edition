# Shared Waves background for public school onboarding

Date: 2026-12-13

## User request and source

Use the **second uploaded image**, `Waves (2).webp`, as the shared background for the public school application, initial verification and administrator access pages. This is the user's supplied artwork, not a newly generated design.

A visually faithful optimized WebP version was committed at:

`frontend/assets/edusentia-onboarding-waves.webp`

File SHA-256: `99fb4319f34480052351e6340048f2a837888e37247a2f8d0c411430e725728f`. The asset is 800 × 470 px at 9,020 bytes, intentionally optimized for a smooth abstract full-screen background; it contains no user data.

## Scope

All four related public school onboarding screens share `frontend/onboarding-access-ui.css?v=20261213-waves-v2`:

1. `applicant-status.html`: school registration status, including the verification-resend popup.
2. `admin-setup.html`: one-time school administrator setup and password reset.
3. `applicant-setup.html`: verify school application email and create applicant password.
4. `register.html`: register a new school.

The illustration formerly occupying excess horizontal space on the latter two forms was removed to match the previously approved centered-card layout.

The background is presented behind an almost opaque white card. The overlay preserves text contrast, input legibility and Cloudflare Turnstile. Mobile uses `background-attachment:scroll` for stable scrolling. No layout styling is applied to signed-in school dashboards, teacher workspaces or the Platform Administration console.

## Security and release boundaries

No Worker route, Neon database, authentication endpoint, Paystack payment setting, password, licence or email-service credential was changed. No live form was submitted during this frontend UI adjustment.

`tests/onboarding-waves-background.test.mjs` checks the exact optimized supplied image hash, required form controls, uniform stylesheet references, responsive rules and isolation from management dashboards.

`scripts/verify-enterprise-ui-release-assets.mjs` now verifies the shared WebP bytes, all four HTML pages and their CSS/JS dependencies against `app.edusentia.com` with SHA-256 after Cloudflare Pages publishing. Production acceptance requires both successful Pages deployment and its separate live-asset verification job.

Existing unrelated Teacher Library or tenant notification-release gates should not be bypassed.
