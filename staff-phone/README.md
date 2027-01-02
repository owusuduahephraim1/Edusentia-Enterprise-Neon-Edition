# Staff phone alerts and report corrections

The shared workbook now opens as one scrolling sheet without frozen or repeating title rows. The single-student PDF centres the school identity independently of the left crest. Regenerate earlier downloads to see these changes.

The Android opt-in now covers the school administrator, principal and accountant. Each signed-in staff member receives generic prompts for their own unread inbox, with selected categories and Ghana quiet hours. Only new notices from the last day can qualify. A verified MFA session and active membership are required. There is no SMS or new provider. The existing five-minute dispatch schedule and delivery switches apply.

Run the four Node test suites for school-export, attendance-register-pdf-navigator, android-smart-notification-consent and smart-notification-frontend-readiness. With Playwright available, run node staff-phone/browser.cjs using CHROME_BIN for a custom Chromium path. The mock tests do not send notifications. The PR runs the sealed-device migration twice in a disposable PostgreSQL database and reconstructs the protected Worker.

After owner review, the protected workflow uses existing Neon and Cloudflare settings. The migration tests rollback before committing each isolated school and template, and checks the template lock. Keep generic Worker deployment blocked. Stop on any fingerprint mismatch. For recovery restore the previous protected Worker version and revert the frontend changes. The additive tables remain dormant with the previous Worker. No new environment values are needed.

For device acceptance, sign in with MFA using the signed Android app, allow notifications and save. Reopen preferences and check On. Check a fresh authorised inbox alert outside quiet hours, then switch off, save and verify no new prompts. Repeat the teacher and verified guardian smoke checks.

## Registration correction after PR #520

The final Worker still applied an older teacher-only POST check to staff even though the settings GET succeeded. Build the #520 overlay first for the live fingerprint, then apply registration.mjs and run registration.test.mjs from the candidate root. Both validation and publishing exercise the assembled handler with synthetic credentials and an in-memory transaction adapter. Staff enrollment and edits require MFA. Readback and opt-out remain available. No schema or APK change is required. The protected migration rechecks the existing idempotent installation.

Acceptance requires a signed Android device. Verify that a school administrator can save, close and reopen Preferences with Phone Alerts on, receive a new eligible alert outside quiet hours, then turn off, save and reopen with alerts off. Verify a principal and accountant with MFA too. Roll back to the immediately preceding Worker version and revert the web change if the release fails.
