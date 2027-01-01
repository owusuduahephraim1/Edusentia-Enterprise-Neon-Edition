# Executive colour V2 | Pre-release review

QA branch only. The owner must review the evidence and approve a release separately. No changes to schema, data, handlers, authentication, role entitlements, routes, assets, caches or native capabilities are intended. Compare against c3a168632bfb5f2554655e66f30cd798a159a78f.

## Implementation

The V2 colour reference supplies the palette only. The existing shared stylesheet defines --edu-* variables on the enterprise body. Use existing field metadata or .edu-* and data-edu attributes on light content. Keep headings over hero backgrounds white. Use supplied assessment remarks via data-edu-result. Unknown remarks retain a non-evaluative colour. Do not infer thresholds from percentages. Status keys come from record fields. Existing words, values, legends and icons must stay available. Prefer these tokens over new literal values. Isolated public pages and PDF drawing routines use local equivalents where the CSS cascade cannot reach. Keep both settlement-setup.js copies identical.

The same source feeds the synthetic demo build. The shared portal assets apply without tenant IDs, school setup, plan switches or user-specific configuration. This includes both teacher variants and eligible SHS student accounts. Regenerate delivery bundles through their existing pipelines only after approval. Verify fresh and upgraded installations separately.

## Verification

Run from a clean checkout with project test dependencies and Playwright Chromium installed.

- Run npm run verify:pages and npm test, including tests/executive-colour-v2.test.mjs.
- Run node scripts/enterprise-design-system-browser-smoke.mjs and node scripts/platform-workspace-smoke.mjs.
- Run python3 scripts/demo/test_build.py frontend. Build a temporary synthetic demo with python3 scripts/demo/build.py frontend /tmp/executive-demo.html. Point a temporary copy of scripts/demo/smoke.cjs at this file. Keep generated output outside the release tree.
- For each revision run node scripts/executive-colour-review.cjs /tmp/executive-demo.html /tmp/unique-review-directory. Compare the JSON geometry arrays and overflow, inspect contrast flags, rerun discrepancies after content has settled and compare the screenshots. The sample covers visible text over opaque sRGB fills. It excludes transparent layers, gradients, charts, images, shadow-only geometry and hidden states. Review these separately. Synthetic screens cannot certify all accessibility or live permissions.
- Check registration, onboarding and verification at phone and desktop widths without submitting. Exercise search, sort, pagination, popups, focus, validation, hover, disabled and error states. Review in high contrast and increased zoom. Compare printed output and grayscale samples with original page count, signatures, seals and positioning. Preserve standardized output and external files.
- Before release verify protected login and MFA, roles, tenant isolation, test checkout and settlement, upload/selection, Save As, PDF/receipt/ZIP downloads, update/notification consent and cached upgrades on actual Android including 6.0 and Windows. Browser widths do not establish native acceptance. No live transactions or production tests during QA.

## Rollback

Before merge, close the draft and discard the QA build. If approved and later released, halt distribution, revert the PR merge in a reviewed rollback branch, rerun CI and restore the exact previous approved web and demo artifacts through the existing release workflows. For bundled apps use the corresponding signed recovery build with an acceptable version code. Verify asset hashes and refresh behaviour including previously cached installations. Check all roles, tenant isolation, reports and payments before resuming. No database rollback is needed for this presentation-only patch.
