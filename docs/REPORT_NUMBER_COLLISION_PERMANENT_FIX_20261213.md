# Production Report Number Collision, SBA Save and Report Creation Repair

Date: 13 December 2026
Scope: All isolated Edusentia Neon school databases and the future-school tenant template.
Affected pilot: Nipe International School, Basic 3, Term 1.
Release: **Permanent Report Number Collision Repair (OWNER-PROTECTED)**.

## Verified cause
Read-only queries on the real Neon production branch `br-billowing-sun-b5jctvmk` confirmed that the affected learner is an active Basic 3 enrollee for 2026/2027 and has no Term 1 report. The five saved class reports have suffixes 000001, 000002, 000004, 000005 and 000006.

The existing `public.generate_report_number(uuid)` calculates `count(*)+1` for all numbered reports and formats that count as a six-digit suffix. With five numbered reports, it generates `SCH-20262027-000006`, which already belongs to another report. `public.student_reports.report_number` has a unique constraint. The collision aborts `save_report_card` and its transaction. The `sba_workspace('save', ...)` RPC calls `save_report_card` when creating the affected learner's first draft, so unsaved SBA scores do not persist and the learner's report remains absent from the report-card list.

This is **not** proof of an unauthorized deletion or a missing learner enrollment. The failed write was rolled back. Do not recreate the student, alter their enrollment or create duplicate report cards.

## Repair
1. Migration `0106_report_number_monotonic_sequence.sql` acquires a short report-table write lock to seed one independent, noncycling Postgres sequence per tenant. Its starting value is one greater than the **highest issued suffix**, including soft-deleted reports. Reruns never rewind it.
2. The existing certified function `public.generate_report_number(uuid)` keeps the current identifier format and security-definer signature, but uses atomic `nextval` instead of counting rows. It validates the report exists and fails closed if six-digit numbering capacity is reached.
3. No existing report number, assessment mark, score component, student, enrollment, attendance record, revision, or publication is modified by the migration.
4. The shared generator is already called from `save_report_card` (which the SBA save path calls) and `bulk_generate_missing_reports`. No Worker version, role permission, Paystack setting, frontend or score computation needs changing.
5. `install-operational-parity.sh` applies the same migration to future tenants. The protected owner release also installs the migration in the locked, empty future-school template and re-locks it after installation.

## Verification
The dedicated PostgreSQL 17 acceptance tests reproduce the exact gap and verify that the new draft gets suffix 000007, multirow report creation produces distinct numbers, historical soft-deleted numbers are not recycled, and rerunning the migration is safe. Twelve independent PostgreSQL connections concurrently allocate additional report numbers and all remain unique. Source tests check existing SBA/report-card/bulk callers and template installation.

## Owner-protected production release
Workflow: `.github/workflows/report-number-0106-owner-release.yml`.

A merge alone **does not** modify Neon or activate the fix. After CI passes and the PR is merged, the sole repository owner must dispatch **Permanent Report Number Collision Repair (OWNER-PROTECTED)** from `main` with the exact confirmation `AUTHORIZE_REPORT_NUMBER_0106_RELEASE`. Approve the existing `paystack-live-verification` protected GitHub environment.

The release script `scripts/report-number-0106-production-migration.sh` uses the established vetted Neon direct URL helper, checks GitHub owner/source revision, independently attests the **primary compute and exact production Neon branch** for each database, checks each tenant registry/identity/permissions, and performs a read-only preflight before any migration. It computes opaque cryptographic digests of all school/student/report/assessment rows before and after each schema migration, failing if any rows change. The new-school template is kept locked except during the owner-protected migration, including automatic re-lock attempts on failures.

No paid service, Paystack transaction, Worker release or frontend deployment is required. The live Worker already invokes the database function under the existing role authorization.

## Post-release teacher acceptance
Once the workflow succeeds, return to the class-teacher SBA Scores Entry page, select Basic 3 / Term 1 and the correct subject, and re-enter any previously unsaved marks for the affected learner. The failed transaction did not save those marks. Click **Save** and confirm the normal saved-row indication and refreshed marks. The first valid save creates the learner's draft report using the next free number. Verify the learner appears under **Report Cards** and can open/save without a uniqueness error. Do not infer missing Exam scores are zero; the user must enter the actual examination result when available.

Check the database read-only that the report has a unique number and its linked score entries exist. Compare the previous five report numbers and totals unchanged, and verify the same function/sequence is installed in the second school and locked future-school template. Do not fabricate the learner's marks, automatically publish a draft, or bypass Principal approval policy.
