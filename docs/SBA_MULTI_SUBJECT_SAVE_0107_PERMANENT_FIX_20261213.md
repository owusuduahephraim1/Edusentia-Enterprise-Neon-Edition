# Permanent SBA Existing-Report Multi-Subject Save Repair (0107)

Date: 13 December 2026
Repository: Edusentia Enterprise Neon Edition
Scope: All isolated school tenants, Nipe pilot and the locked future-school template.

## Verified source-level failure

The certified `public.sba_workspace('save', ...)` method creates a new `public.subject_results` row when a learner already has a draft report but does not yet have a result for the selected subject. The protected `subject_results` trigger, `protect_subject_results_mutation`, requires the internal transaction-local `app.report_write=on` marker before an INSERT or UPDATE. The old SBA function set that marker **after** attempting to insert the subject result. The call therefore raises a permission error and the entire SBA score request rolls back.

The first-ever subject can appear to save because the SBA path first calls `save_report_card` to create the learner's report; that certified function has already set `app.report_write=on` by the time SBA creates its subject row. Subsequent subjects have a preexisting report, skip this initialization and encounter the missing marker. Both individual Save and Save changed rows call the same server method.

This is a separate defect from the report-number sequence collision fixed in release 0106. **Do not** recreate any learner, report, subject result or score entry to work around it.

## 0107 corrective change

- In the canonical SBA foundation and additive function replacement, move the existing `app.report_write`, `app.sba_canonical_write` and change-reason setup before the conditional creation of the missing `subject_results` row, after all actor, scope, report version, report status and scheme checks have passed.
- Preserve the original security-definer function's signature, row-level access, validation, idempotent receipt, version increment, report revisions and submitted-score guard.
- The additive `0107_sba_existing_report_write_guard.sql` is function/schema-only. Existing academic rows and report numbers are not modified.
- Install on every future school through `install-operational-parity.sh` after 0106.
- No Worker code, frontend change, payment setting, licence change or Paystack transaction is required.

## Synthetic CI acceptance

The PostgreSQL 17 test invokes the exact SQL function, recreates the live-style `protect_subject_results_mutation` behavior and exercises **two distinct classes** with preexisting student reports and additional subjects. It resets the transaction-local authorization before each save to simulate a fresh Worker request. It asserts a successful saved acknowledgement, one existing report per learner, correct version advancement, new canonical subject score and preservation of prior subject scores.

These tests run in both the SBA integration workflow and the owner-protected 0107 release workflow, without production secrets.

## Owner-protected production installation

Workflow: `.github/workflows/sba-existing-report-0107-owner-release.yml`

After CI checks pass and the PR is merged to `main`, the sole GitHub repository owner dispatches **Permanent SBA Multi-Subject Save Repair (OWNER-PROTECTED)** from `main`, entering exact confirmation `AUTHORIZE_SBA_EXISTING_REPORT_0107_RELEASE`. Approve the existing `paystack-live-verification` protected environment.

The release script `scripts/sba-existing-report-0107-production-migration.sh` verifies the production branch `br-billowing-sun-b5jctvmk`, the direct primary compute, the runtime DB role, school registry and isolated database identity. A **read-only audit** must succeed before applying the schema migration to each school and, with temporary access, the locked new-school template. The template is re-locked even on an exception. The production script fingerprints existing academic data before/after each schema-only migration and rejects unauthorized changes. No student data are printed in GitHub Actions.

## Real user acceptance

As the assigned teacher, open **SBA Scores Entry** and select each affected class, subject and active term. For a learner who already has a draft report from another subject, enter one valid actual assessment mark and click **Save**, then refresh and ensure it persists. Repeat for several subjects and for **Save changed rows**. Confirm report card subject totals reference the same canonical marks and previous saved marks remain unchanged. Blanks are missing scores, not zero. Do not publish or approve reports as part of this fix.
