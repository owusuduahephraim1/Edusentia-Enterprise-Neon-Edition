# Permanent short public student admission numbers
**Date:** 10 December 2026
**Status:** QA implementation. No production migration or Nipe renumbering authorized by this PR.

## Supabase baseline and Neon safeguards
Read the preserved Supabase reference archive in the Edusentia Enterprise Library before implementation. Its student directory, enrollments and `generate_school_identifier` use a canonical `admission_no`. In the Neon edition, migrations `0058_reusable_student_admission_numbers` and `0080_shared_division_student_admission_numbers` permit **canonical number reuse after archive**, while `save_student` inserts the student before inserting their first enrollment. Therefore, stripping leading zeros from `admission_no` would not create a safe permanent identity. Do not change either reference implementation.

## Additive design
`database/reference-compat/0102_permanent_student_public_aliases.sql` adds:
- A nullable, immutable-once-set `school_settings.public_school_code`, configured only by protected tenant provisioning from the master-approved public code (`WWM26`, etc.). Existing schools without an approved alias keep NULL.
- A separate, append-only `student_public_aliases` mapping based on immutable student UUID and distinct never-reused public number, with no cascading delete or personal data.
- A monotonic `student_public_alias_sequences` allocator per **original admission division**, using PostgreSQL's atomic `ON CONFLICT DO UPDATE` and a per-student transaction advisory lock.
- An `AFTER INSERT ON enrollments` trigger so the initial admission class determines the alias. `CR` (Crèche), `KG`, `NS`, `BS` etc. come from the already approved `student_class_identifier_prefix` mapping. Promotion and later class changes never alter the public alias.
- Restricted table privileges and read-only wrappers around the **existing class/role/archive-scoped** `search_students_v5` and `get_student_record_v5` certified routines. These preserve the original authorization and add `public_admission_no` in authorized responses. A public alias search also resolves to the student UUID, avoiding confusion when a canonical number has been recycled.
- Provisioner calling `app.configure_student_public_school_code` before a new isolated tenant becomes ready. No extra school-identifier configuration step for nontechnical administrators.

The UI shows the public alias first where available and the canonical admission number beneath it. The Student Directory CSV adds `public_admission_no` **without removing** `admission_no`. Existing Nipe report cards, signed QR links, archival reports, enrollment records and student portal integration still use the canonical admission number. Do not change those until separately reviewed for full alias compatibility.

## QA evidence
- Dedicated Neon project `damp-bird-25634962`, **child branch only** `qa-student-public-aliases-20261210` (`br-fancy-silence-befb59hi`), database `edusentia_qa_000001`. A 28-statement additive migration completed atomically. Master QA and production remain untouched.
- Verified schema migration marker, allocation trigger and no public alias INSERT permission for `edusentia_worker_runtime`.
- Inside a SQL SAVEPOINT, used a synthetic configured school (`WWM-000001` -> `WWM26`), two newly enrolled Basic 5 learners. Returned `WWM26-STU-BS1` and `WWM26-STU-BS2`, retaining old `WWM000001-STU-BS001/002`.
- A direct attempt to update an issued alias returned SQLSTATE 42501 as intended.
- Authenticated test using synthetic QA administrator role confirmed `search_students_public_v1` and `get_student_record_public_v1` recognize short public IDs.
- After archiving the original student and reusing canonical `WWM000001-STU-BS001`, the new student received `WWM26-STU-BS3`. Original alias `WWM26-STU-BS1` remained linked to the archived UUID.
- A separate synthetic Crèche registration returned **\`WWM26-STU-CR1\`**, retaining the canonical **\`WWM000001-STU-CR001\`**. This was rolled back, including the temporary Crèche class.\n- Every synthetic user, alias, enrollment, class update and temporary school-code setting was **rolled back to the savepoint**; readback: zero student records and aliases.

## Backup and restore parity verified in isolated QA

The initial feature revealed that the encrypted backup exporter and restore service used fixed table inventories. Without adding the new alias maps and their serial allocator, recovering a newly registered school could inadvertently reissue a public student number. **This issue has been addressed before any production release.**

- Additive migration `0103_student_public_alias_backup_restore.sql` extends the existing protected Worker backup table allowlists and introduces a narrow restore helper for these two permanent identity tables.
- `worker/src/backup-service.ts` includes both `student_public_alias_sequences` and `student_public_aliases` in every new encrypted backup package.
- `worker/src/restore-service.ts` replays the immutable alias rows **after** original student records but **before** enrollments that could otherwise trigger new numbers. Historical alias mappings are never cleared or overwritten. The serial high-watermark uses `GREATEST(existing, archived)`, so a restore cannot rewind numbering.
- A mismatched historical alias row causes a restore error. Schools with an assigned public code cannot import older backup packages lacking either table or a matching public school identity. Legacy backup packages remain acceptable for schools with no public code, including Nipe, because the two absent tables are skipped instead of fabricating counts in the signed manifest.
- The production release gate now requires **both tenant migrations 0102 and 0103**, read-only checks for restore helper ACLs and backup allowlist, all isolated school tenant databases migrated, and the Nipe school identity and zero historical aliases unchanged.

**Real isolated SQL acceptance:** After applying 0103 on QA child `br-fancy-silence-befb59hi`, a synthetic processing backup successfully read both new tables through `backup_worker_read_batch`. A separately authenticated synthetic `school_restore_jobs` context replayed an identical saved alias idempotently, attempted a serial rewind (rejected by preservation of the higher number), and attempted an alias conflict (rejected with SQLSTATE 23505). All test jobs, students and aliases were rolled back to savepoints; counts returned to zero. This validates the **database layer** only, not an authenticated end-to-end R2 ZIP restore. The final protected staging acceptance must still verify encrypted ZIP round trips and no data loss.

## Production gates
1. Pass all Node, Chromium, Worker, tenant template and disposable Postgres checks. Confirm full historical import, report publication and student portal compatibility.
2. Obtain protected owner approval for **tenant schema** `0102` on the locked template and existing isolated tenant databases. Verify Nipe school short code is NULL, Nipe student counts and admissions identical, no generated aliases for historical students.
3. Verify tenant-template and serving Workers use the same certified schema before publishing code. Do **not** serve the new certified wrappers until `0102` is installed in every tenant database that may be routed.
4. Confirm new school provisioning receives the master public code and sets it one time, and that school-specific MFA and role boundaries remain intact.
5. Perform a user-visible read-only UAT for a synthetic new school, then activate approved future registrations through their existing protected flow.
6. Do not enable public applicant onboarding, Paystack LIVE, disaster recovery, or historical Nipe alias backfill in this release.

**Limits:** Only Student Directory and Student Record editing show short aliases in this first stage. Report cards, certificates, ID card QR, external exports and their signed historical identifiers remain canonical. Any proposal to replace those must retain dual identification, auditability and reissue controls.