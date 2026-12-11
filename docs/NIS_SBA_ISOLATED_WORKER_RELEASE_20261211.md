# Nipe SBA five-column score register: isolated Worker candidate
Date: 11 December 2026

## Scope and root cause
The NIS Term 1, 2026/2027 five-component Computing pilot is the school-approved reference:
TEST1 20 marks/10%, TEST2 20/10%, GROUP 40/20%, PROJECT 20/10%, EXAM 100/50%.
Of 13 authorized pilot class-subject scopes, 12 still resolve to the legacy global two-component scheme. Four of these have saved legacy marks, including genuine recorded zeros. Never replace, derive or delete old student marks.

PR #220 established a school-only MFA preview and audited approval endpoint and installed the additive Nipe database function in **edusentia_nis_000001**. Readback: two schemes, seven components, 32 entries (including eight zero scores), ten subject results, six reports, 13 scopes, no approval transitions. The production Worker from PR #220 **did not deploy** because `student_alias_activation_gate` blocked the regular production pipeline. Cloudflare frontend was published, but the back end is not yet confirmed serving the new endpoint.

## Why we cannot deploy main blindly
The protected 11 December Nipe GH₵2 Live release (GitHub workflow run 48747352882, completed 08:49 UTC) deployed a one-hour Nipe-only Paystack version from frozen Worker commit `1a8601922e5f58e7a23ae60ae9bd8895d695c65b` and **exactly three billing files** from `d45e8f4b0d6e153cd41e9d85f630d2fe6325df76`. That release retains an operational callback and payment reconciliation flow. Its initial one-hour checkout expiry must not be confused with permission to replace the live webhook handler. Nipe's actual master record at 13:19 UTC has one order with status `activation_issued`, amount 200 minor GHS units, and four billing audit events (checkout initialized, payment verified, authorization issued, authorization reissued). The plan is still labelled Professional at the control-plane review; licence redemption remains a separate workflow.

Main also contains **unreleased student public alias migrations (0102 to 0104)** and related Worker changes which cannot be published until a separate, protected student-alias release completes. Neither a general Worker push nor setting `STUDENT_ALIAS_PRODUCTION_RELEASE_APPROVED=true` just to serve the SBA API is acceptable.

## Narrow candidate build and controls
The dedicated GitHub workflow `.github/workflows/nis-sba-isolated-worker-candidate.yml` is **no-deploy**. It reproduces the freeze-base Worker and the three exact currently approved payment source files, then overlays just `worker/src/sba-scores.ts` from this PR. `worker/src/routes.ts` remains the unchanged frozen route, and that route already dispatches to `handleSbaScores`.

The validation requires:
- exact pinned immutable source revisions; source payment files byte-identical to the owner-released payment snapshot;
- a four-file allowlist, all changes restricted to the existing billing three plus the SBA handler;
- absence of student-alias migrations and symbols;
- unchanged production Worker name, R2 bucket, cron schedule, disabled-by-default source payment settings;
- Worker TypeScript compilation, live-payment behavior and webhook-signature regression tests, existing SBA tests and in-memory MFA/admin API tests;
- Wrangler **offline dry-run only**. No Cloudflare API token, live key, Neon credentials, traffic migration, R2 write, database change or Paystack request.

## Subsequent controlled production release (NOT included)
After green CI, separately confirm the **actual current live deployment ID** and version allocation with the Cloudflare API. A new owner-approved release must preserve the **actual serving Paystack credential bindings, webhook signing mode, settled-order verification, custom domain, cron triggers, R2, DB secrets and traffic allocation**. Reproduce the exact current production executable, not an older default-off bundle, and prove that only the SBA handler was added. Upload as a nonserving candidate and compare traffic allocations; confirm no in-flight billing. Promote only with GitHub protected owner authorization and tested rollback to the **currently active** version. Test unauthenticated API denial and authenticated MFA administrator preview; verify payment callback without initiating another charge. Do not change unrelated student-alias gates.

Approved classes that contain no saved results may then be individually authorized through the NIS School Administrator review interface. Scopes with saved marks remain protected; a separate signed school policy and historical-result reconciliation are required before those four subjects can use the five new entry fields. The school-wide legacy scheme must remain intact for historical reports.
