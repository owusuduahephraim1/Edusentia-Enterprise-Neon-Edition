# Edusentia SBA Scores Entry | NIS pilot and Ghana public-school release controls
Date: 3 December 2026. Status: DEVELOPMENT PR #99, **not deployed**. Supabase remains the read-only reference.

## Verified baseline and scope
Nipe International School (NIS) currently has an active, school-global scheme **Standard 50/70**, but its actual component configuration is **CA (maximum 50, weight 50%) and EXAM (maximum 50, weight 50%)**. The title does not match the recorded mathematical allocation. Never rename, replace, backfill or convert existing historical scores silently. On the read-only December 3, 2026 check, NIS had 58 active enrollments and no saved canonical report cards or assessment score entries. These counts are a point-in-time observation, not a guarantee of future emptiness.

The integration uses the existing certified public.student_reports, public.subject_results, public.assessment_score_entries, assessment_schemes and assessment_components. It does **not** maintain duplicate mark tables. Teacher Library, attendance, report publication and other legacy screens must remain functional.

## Ghana standards boundary
The National Council for Curriculum and Assessment (NaCCA), *National Pre-Tertiary Learning Assessment Framework* (2020), section 5.1.1, specifies an Internal Assessment Score (IAS) assembled from four different assessments in a term, contributing **30%**; an End-of-Term Exam Score (ETES) contributes **70%**. Its illustrative CAT sequence uses group task, class test, group task and project. Source: https://nacca.gov.gh/wp-content/uploads/2025/11/National-Pre-Tertiary-Learning-Assessment-Framework_-24062020.pdf, PDF page 27 (printed p. 13) and following SBA tables.

**Do not assume this 2020 document proves the exact live 2026 GES directive** for every level. Prior to government school activation, the school must verify any more recent applicable GES/NaCCA/WAEC rules, level-specific formats and proficiency reporting. Kindergarten observational records, Basic School SBA and SHS assessments may require distinct structures, not one hard-coded five-component model.

## Suggested configurations for discussion, not live data changes
| Illustrative component | Raw maximum | Private-school 50:50 example | Public-school 30:70 *example* |
| --- | ---: | ---: | ---: |
| CAT 1: Group Task | 20 | 10% | 6% |
| CAT 2: Class Test | 20 | 10% | 6% |
| CAT 3: Group Task | 40 | 20% | 12% |
| CAT 4: Project | 20 | 10% | 6% |
| End-of-Term Examination | 100 | 50% | 70% |
| **Total weighting** | | **100%** | **100%** |

These are **engineering samples**, not official NaCCA subcomponent mark allocations. School management must approve their preferred internal weight breakdown, raw maximums and component labels before any school-level creation or enablement. For NIS, the proposed five-component private scheme must be created as a new year/term/class/subject-specific scheme in Academic Configuration, never by editing its global CA/Exam scheme or historical scores.

## Exact protected pilot configuration
SBA enablement is disabled by default at every tenant. The System Administrator with verified MFA must choose **one term, one class, one subject**, preview the resolved assessment scheme and its raw maxima/weights, confirm a policy note and expected scheme/component fingerprint, and explicitly authorize that exact combination. Each additional scope requires a separate approval. Any change to the approved component IDs, weights, required flags or maximum marks invalidates that scope until reapproved. A historical result recorded under an incompatible scheme, or an already submitted, approved or published report card in the selected pilot term/class, blocks activation.

A teacher can open only an approved, assigned class-subject-term. Blank raw marks remain **missing**, not zero. Updates are bounded to explicitly edited components, with validation against maximum marks, optimistic report version checks, idempotent receipts and a canonical grading recalculation. A submitted/approved SBA batch is locked across existing Report Cards and new SBA routes. Report Cards only makes score inputs read-only for the specifically approved subject scope, leaving other subjects' existing workflows operational.

CSV imports are restricted to the authorized scope, 1–80 learners per batch, server-side validation without writes, a 15-minute bound to teacher and school, and a single atomic commit with replay-safe receipt. The CSV import is the Excel-compatible path; binary XLSX imports are not implemented.

## Release gates
1. **Repository validation**: Worker Quality Gate, disposable PostgreSQL 17 SBA integration, Ghana CASS regression and Teacher Library validation must all pass for the exact final commit. Nonproduction Worker build and browser tests must pass without unprotected credentials.
2. **School-approved assessment scheme**: Obtain NIS leadership authorization for exact pilot term/class/subject, CAT labels, raw maximum scores, component weights, grade thresholds and teachers. Confirm any additional public-school government requirements for those schools.
3. **Production backup**: Verify a fresh recoverable school database backup and R2 backup/recovery path, consistent with existing encrypted backup procedures. Never use a copied-live-data database on a public staging endpoint.
4. **Synthetic and safe read-only acceptance**: Negative tests for cross-school access, unassigned teacher, closed term, omitted marks, stale report version, stale scheme fingerprint, CSV validation rollback, submitted/approved locks, Principal review and report editor coexistence.
5. **Protected release**: Only after the above conditions, review/merge PR #99 via protected GitHub workflow, deploy with SBA default OFF, install migrations on template and approved tenants with verification and rollback planning; do not add costly services.
6. **Limited NIS teacher/Principal UAT**: Explicitly enable one signed-off NIS scope after checking published scheme. Enter test marks for designated non-sensitive test learners, compare the canonical Report Card and PDF, and exercise teacher review corrections. Expand scope only after acceptance.

## Verified first NIS pilot scheme (3 December 2026, 11:42 UTC)
The system owner explicitly approved the first pilot scope **Basic 3 / Computing (ICT) / Term 1, 2026/2027**, after approving pilot release. A guarded, additive single-statement transaction was executed against only `edusentia_nis_000001` using the maintenance role and the existing passed full encrypted backup/recovery gate. The transaction created the active, scope-specific scheme:

- Name: `NIS Basic 3 Computing (ICT) SBA 50:50 Pilot - Term 1 2026/2027`
- Scheme id: `4609e4b5-fdfa-4e52-a04b-b421cf7059c9`
- Components: TEST1 (20 maximum; 10%), TEST2 (20; 10%), GROUP (40; 20%), PROJECT (20; 10%), EXAM (100; 50%)
- Exact scope: year `accc7c8d-6402-40b6-84c8-e534e0e4dbd0`; term `76b04d5e-175d-40ef-90b3-9f55c8c4d0e6`; class `20f45304-8b2e-407d-91fe-eb3a7f660fa4`; subject `76951cf8-63d6-4b05-93d5-8d4746d6ca19`
- Verified enrolled learner count at configuration: 6
- The old global `Standard 50/70` scheme remains unchanged, with two 50% components.
- `resolve_assessment_scheme` returns the new scheme for this exact pilot scope.
- **No student results, component scores or report cards were inserted, altered or deleted.**
- **No `sba_entry_scopes` entry or `sba_entry_settings.enabled=true` exists.** MFA-controlled activation must still be completed by the authenticated School System Administrator inside the app.
- Audit triggers recorded the reason for the one new scheme and five components.
- The exact guarded SQL is preserved at `database/pilots/nis-000001-basic3-computing-term1-2026-27.sql`; this is a one-time recorded script, **not** wired to generic tenant upgrades and must not be rerun.

### Operational activation (no bypass)
1. Sign in as NIS **School System Administrator**, with required MFA assurance.
2. Open **SBA Scores Entry** in the academic navigation.
3. Select **2026/2027 → Term 1 → Basic 3 → Computing (ICT)**.
4. Choose **Review current assessment scheme**. Confirm all five expected components, maxima and weights, six enrolled learners, zero conflicting results and zero locked reports.
5. Record school policy approval in the provided note, then choose **Approve selected pilot scope**. Only the selected NIS term/class/subject is enabled.
6. Use assigned Subject Teacher access for careful end-to-end UAT with non-sensitive or designated test records; Principal reviews and Report Cards must agree. Preserve other classes/subjects and production historical marks.

## Current disposition
Code and school-specific 50:50 scheme are deployed/configured, but **score-entry activation is not yet completed**. The NIS School System Administrator must provide MFA-backed authorization in the app. Do not impersonate school administrators or insert approval rows manually. WWM and all other school scopes remain unactivated.
