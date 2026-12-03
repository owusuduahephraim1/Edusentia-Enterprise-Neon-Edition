# Phase 8 | Enterprise Cross-Host UI Release Assurance

**Date:** 3 December 2026  
**Type:** Non-invasive release integrity and operational QA hardening

## Context and verified issue

The Phase 7 sticky E-logo identity header is working in the user's authenticated school workspace. Its native UI reference is still held in `reference/certified-ui/`, as described in `docs/CERTIFIED_UI_PARITY.md`. No changes to the certified source or Supabase implementation are needed for release checks.

During this stability review we rechecked the existing `.github/workflows/verify-cloudflare-app-pdfjs.yml` workflow for the previous PDF.js repair. Its **live custom-domain job failed** on its first deployment, despite successful repository checks and later end-user confirmation that PDF printing works. The job reported only a combined missing-library/HTML error after numerous retries, without disclosing whether the failed condition was an HTTP response, a binary SHA mismatch, or an old HTML application shell. This obscures the distinction between release delivery and a possibly restricted GitHub Actions vantage point.

The application's school interface and Platform Super Admin both depend on many other versioned CSS and JS files. The first Phase 8 source check also discovered that `frontend/platform-saas-admin.html` included the Phase 7 sticky banner **CSS** but omitted `enterprise-sticky-headers-v7.js`, so responsive topbar-height measurement was not active for Super Admin. This exact missing script reference has been added without changing workspace business logic. The previous workflow checked only PDF.js and would not automatically catch missing files from future UI releases.

## Implementation

The existing Cloudflare release-verification workflow now runs:

1. **Local source integrity** on every relevant UI pull request or main-branch push. It verifies that both the school `index.html` and Super Admin `platform-saas-admin.html` reference one known version of all critical first-party interface files; all these files must physically exist in the Cloudflare Pages `frontend/` deployment source. The school service worker must include both Phase 7 files and the verified PDF.js worker. Certified PDF.js library and worker integrity checks remain mandatory.
2. **Custom-domain verification** only on main-branch releases and explicit manual runs. It requests the actual `https://app.edusentia.com/` entry points plus critical CSS, JavaScript and PDF.js assets and compares their SHA-256 to the repository source. A 200 response serving the dashboard HTML in place of JavaScript or CSS fails with an explicit **HTML fallback** diagnosis. Stale source revisions, checksum differences, missing or blocked HTTP responses produce distinct error messages.
3. **Propagation tolerance** through bounded retry attempts on the custom domain. This protects release checks while Cloudflare Pages finishes publishing. After retries are exhausted the workflow explicitly reports **NOT VERIFIED**, never a false success.

The verifier is `scripts/verify-enterprise-ui-release-assets.mjs`. Use `node scripts/verify-enterprise-ui-release-assets.mjs --source` for a fast offline source check or `node scripts/verify-enterprise-ui-release-assets.mjs --live --attempts=18` to verify the actual production custom domain from a network-enabled environment. The workflow also supports `workflow_dispatch` for a manual check.

## Safety boundaries and interpretation

This update changes a verification script, CI workflow and Node contract tests, **plus one missing script reference in the Super Admin HTML shell**. It reuses the existing Phase 7 sizing code and does not change UI styling, route behavior, grade calculations, Principal signatures, approved reports, finance ledger, user roles, authentication, database schema, R2 content or existing school records. There is no requirement for users to sign in again, re-upload report templates or reinstall applications.

A successful source check is **not** equivalent to a successful custom-domain check. A failed remote check must be investigated: the production host might have mismatched content, or requests from GitHub Actions might be affected by Cloudflare bot/IP restrictions or response transformations. Any such case must be explicitly distinguished before labeling the live production release verified.

## Acceptance

- Node tests for the source manifest and verifier contract pass.
- Existing Teacher Library, SBA, grading, Finance, report-card PDF and role browser checks remain green when triggered by their regular workflow.
- The custom-domain job reports a specific asset mismatch or a successful verified checksum for the actual app host.
- The stable Phase 7 sticky blue E-logo header remains unchanged.
