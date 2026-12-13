# SBA five-column school-wide button: permanent route recovery

**Date:** 13 December 2026  
**Scope:** Edusentia Enterprise Neon Edition, all classes, all eligible subjects, all active school tenants and future schools.

## Reproduced defect

The **SBA Scores Entry → Apply five-column SBA standard to school subjects** button calls `POST /api/sba/school-standardize`. The active reviewed Worker source did **not register that route**, returning a no-match response rather than calling the existing universal database function. The original Nipe-only `/api/sba/standardize` path remained, but it was restricted to the historic NIS pilot and cannot safely substitute for all schools. Compounding this, `frontend/sba-scores.js` set the inline error element's `hidden` attribute to false but left the `hidden` CSS class, which enforced `display:none!important`; the error appeared as an inert button.

## Fix and persistence

- Restored `/api/sba/school-standardize` routing to `public.sba_standardize_school_scopes(jsonb)`, with a proper term UUID, role and MFA approval gate. Retained the NIS-only compatibility endpoint, without expanding its access.
- Removed the stale hidden error class and added a visible failure toast, failure explanation, and loading-state cleanup.
- Preserved the exact certified universal SBA 50:50 definition (20/20/40/20/100, weights 10/10/20/10/50) by recovering `database/reference-compat/0105_universal_five_component_sba.sql` from the previously deployed source commit `58a00548c5144a51ec7d781d0202f3c011b35258`.
- Added that script to future-school operational tenant installation. Existing Nipe/Frihans already have this RPC, so their database need not be modified.
- Versioned the PWA SBA frontend asset to avoid stale cached scripts, while retaining certified UI version lineage.

The universal RPC is tenant-scoped, term-scoped and selected class/subject scoped. The signed-in School System Administrator must review eligible scopes, record the approving leader's policy and confirm an exact current preview with verified MFA. It refuses existing subject marks, submitted score batches, conflicting policies or locked report cards. It neither rewrites a zero nor changes old report revisions. Previously approved schemes are reported as already standard, not duplicated. These safeguards **must not be disabled** merely to standardize a particular subject.

## Production read-only verification

Neon project `calm-grass-25059501`, primary branch `br-billowing-sun-b5jctvmk`:

- Master active tenant inventory: `NIS-000001 → edusentia_nis_000001`; `FEC-000004 → edusentia_fec_000004`.
- Both live tenant DBs have `public.sba_standardize_school_scopes(jsonb)` and the immutable `public.sba_universal_standard_audit` table. The runtime Worker role has EXECUTE permission. **No production student, subject, score or report data were changed** in the read-only verification.
- Actual controlled school scheme approval is never run automatically during deployment. Only the administrator can review/select/approve eligible scopes in the UI.

## Synthetic QA

Disposable PostgreSQL 17 runs:

1. Basic 3 Science and Creative Arts are eligible, as is Basic 4 Science, subject to no prior marks/locks.
2. Apply approved five-column schemes to the chosen scopes atomically and verify exact component weights and append-only audit.
3. Prove Basic 5 Creative Arts in another term is supported.
4. Prove server-side unauthorized teacher / missing MFA / wrong preview fingerprint / duplicate use are rejected.
5. Verify existing subjects, saved zero marks, score components and student reports are bit-for-bit preserved.
6. Check school-code independence using another tenant-style identity in synthetic data.

The Worker Quality Gate, independent PG17 integration and private release candidate tests must pass. Obsolete NIS-only candidate check that compares against an old December 11 Paystack source SHA is not an authority to revert approved December 13 pricing or Paystack settings.

## Protected release #7 tenant-preflight failure and permanent correction

The first manually dispatched **SBA School-wide Route Repair (OWNER-PROTECTED) #7** failed before any upload or promotion. Its master-only credential `EDUSENTIA_PRODUCTION_OWNER_DATABASE_URL` was able to attest the master registry and approved Paystack Live serving Worker, but PostgreSQL rejected CONNECT for `edusentia_nis_000001`. The original workflow incorrectly reconstructed each tenant URL from the master-only secret. No changes were made to student data, Paystack, Cloudflare versions or permissions.

The repaired workflow keeps the owner credential **only for read-only master tenant inventory** and obtains an independent, already-maintained **edusentia_runtime** URL from the existing repository secrets `NEON_DATABASE_URL || DATABASE_URL` for read-only school RPC attestation. It never grants access to the owner account or creates a new production credential. The utility `scripts/sba-schoolwide-readonly-tenant-url.mjs` verifies Neon endpoint/TLS, runtime login, master-registry tenant code and canonical tenant database mapping, preventing accidental access to the template, master, recovery or another tenant. The workflow examines each active, isolated-ready tenant dynamically, refuses missing/incomplete tenants, and detects inventory changes. Each tenant SQL connection has `default_transaction_read_only=on` and checks current branch, current role, real database, `app.tenants`, universal function and restricted Worker EXECUTE privilege.

This fixes the mistaken credential selection without weakening authentication, database grants or the previously certified assessment safeguards. **Rerun the same owner-protected workflow on the latest main commit after green PR checks.** Do not rerun the original failed run with its old workflow revision.

## Owner-protected release

**Do not deploy the raw repository Worker directly.** It includes payment-disabled defaults and would risk replacing already approved Paystack Live.

1. Merge reviewed PR #294 after green gates. Confirm current main is checked out and its new Worker/page source hashes are used.
2. GitHub Actions → **SBA School-wide Route Repair (OWNER-PROTECTED)** → **Run workflow**, main, confirmation `AUTHORIZE_SBA_SCHOOLWIDE_ROUTE_PRODUCTION_REPAIR`. Owner-protected environment: `paystack-live-verification`.
3. Protect the serving payment-enabled Worker. The rollout fails closed unless its current version is `54c26be6-8a0d-40b1-afcd-2f749ef40d84`, the verified pricing release. Do not bypass this guard if a newer Worker has been deployed. Instead audit and rebase the candidate onto that newer serving version.
4. The owner workflow verifies the production master Neon branch, actual Nipe and Frihans registry, and each school's existing universal RPC/permission without mutation. It builds the protected worker with only the reviewed SBA module added and leaves Paystack Live, email, reset, R2 and all secret descriptors untouched.
5. Upload candidate with zero traffic, verify all bindings against the serving Worker, then promote to 100% with rollback and an anonymous POST test for `/api/sba/school-standardize`. Status 401/403 confirms secure routing. A 404 or 2xx is a release failure.
6. Successful protected release triggers Cloudflare App Pages deployment and full site asset digest checks. Production release acceptance requires independently successful Pages publication as well.
7. Have the School System Administrator open SBA Scores Entry, select Basic 3 Science or Creative Arts, choose **Apply five-column SBA standard to school subjects**, verify the correct term/class/subject eligibility review, select only eligible items, supply the approval note, and confirm. Repeat on another class and future term. Do not manufacture or change real learner marks for a test.

**Developed by Nana K IT Solutions Consult.**
