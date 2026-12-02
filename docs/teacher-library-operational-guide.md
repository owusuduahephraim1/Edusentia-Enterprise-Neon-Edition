# Teacher Library, Neon Edition

**Status:** deployed to Edusentia Neon production and enabled for the NIS school pilot as of 30 November 2026. Other schools require separate leadership opt-in; the existing Supabase implementation remains a read-only certified baseline, never a migration target. Live deployment of subsequent enhancements still requires GitHub CI and the existing protected Worker/Pages workflows.

## Workspace layout

- **Overview:** schemes, curriculum verification, lesson sessions, reviewer queue, resource counts and quick links.
- **Schemes of Learning:** teacher-uploaded PDF schemes, text extraction, source-page tracking and explicit week confirmation. The principal has a school-wide register.
- **Lesson Plan Generator:** term-boundary and timetable-aware drafts for a selected range of verified curriculum weeks and chosen teaching days. One dated weekly plan is saved per class and subject; each selected teaching day has its own editable day/date/period and three-phase lesson flow inside that one record.
- **Weekly Plans:** editable drafts, reviewer feedback, submission, PDF export, approved-plan archive.
- **Teaching Resources:** R2-backed worksheet, reading, assessment and teaching-aid files. PDF/JPG/PNG/TXT, maximum 10 MB; resource category, class/subject scope, owner, visibility and archive.
- **Submission & Review:** principal and administrator review of submitted plans; teachers can revise returned drafts.
- **Reports & Activity:** status/subject counts, CSV report (formula-safe cell escaping), school-scoped audit actions.
- **Settings:** school leadership must enable the Library before teachers can write. Library and AI drafting are **disabled by default**. AI requires a separate explicit opt-in.

## Teacher workflow

1. Select academic year, term, assigned class and subject.
2. Upload a scheme PDF, then verify the extracted weekly topics against the source. Scanned PDFs are **not** OCR'd; manual entry is provided. In the Week editor, four planning fields (learning objectives, teaching/learning resources, learning activities and assessment/evaluation) are **automatically suggested based on the saved scheme topic** where missing. These are locally generated teaching proposals, not text claimed to have been extracted from the PDF. The teacher can keep or edit every field, choose **Fill empty planning fields** or **Regenerate alternative suggestions**, and must tick the verification checkbox and **Save and confirm this week** to persist. Other original fields, including strand, sub-strand, indicator and source text, are never regenerated. Unsaved teacher edits are retained while switching scheme weeks in the same workspace. Alternative generation requires confirmation before replacing existing text and clears the verification checkbox; confirmed weeks are never silently modified.
3. Review teaching weekdays. Timetable entries preselect weekdays when available. Generate one lesson-plan draft for each verified week, with every selected teaching day in its own dated row. Multiple periods on the same weekday remain attached to that day.
4. For weekly AI preparation, set the first and final week to the same confirmed week and choose **Prepare week with AI**. Generate and review day-specific Starter, Main with assessment, and Plenary suggestions, then save all teaching days as one weekly draft for Principal approval. If AI fails, retry the remaining day without automatically saving partial plans. Existing historical records are preserved. Edit each lesson. If the school explicitly enabled AI, use **Suggest with AI** in the lesson editor to obtain optional activity/assessment suggestions. Suggestions are never saved automatically and do not override the confirmed scheme topic or objectives.
5. Upload a PNG/JPG in Teaching Resources (leadership uses Settings). Select fields and draw boxes on the form, then save that template version. Mapped exports include the completed form and a full lesson-details sheet for overflow. Export each plan in A4 format.
6. Submit for principal approval, address any returned feedback, and archive approved plans to retain history.

## Removing uploaded templates and teaching resources permanently

**Archive is not permanent deletion.** Archived teaching resources are blocked from download but still occupy private Cloudflare R2 storage. A resource owner, Principal or System Administrator may choose **Delete permanently** to remove the R2 object and its teaching_resources database record. Use the **Show archived teaching materials** checkbox to locate and permanently delete previously archived items as well. A shared resource is not deletable by another teacher who merely has download access.

Custom JPG/PNG lesson-plan layouts show **Delete permanently** beside **Download image** only for their personal owner or school leadership. For school-wide layouts (such as **LESSON PLAN.jpeg**), class/subject teachers see **Request permanent deletion** instead. This creates a tenant-scoped request visible as a request count to the Principal/System Administrator, who may carry out the existing confirmed deletion if no saved lesson plans reference the template. A teacher may cancel their own pending request. Requests never automatically delete files or grant school-wide removal rights to teachers. School-wide layouts belong to Principal/System Administrator management. The Edusentia built-in official three-phase A4 layout is code-generated, not a removable uploaded item.

Every permanent removal requires a separate explicit irreversible-deletion confirmation and an authenticated, tenant-scoped Worker API request. The server authorizes file ownership and checks the school before reading the trusted R2 object key. The Worker deletes the private object and confirms that it is absent **before** finalizing the associated metadata deletion. A failed storage removal leaves the database record in place. If metadata deletion fails after R2 removal, the record remains visible so **Delete permanently** can be retried. Database authorization is rechecked during finalization, with the exact key required.

**Historical safeguard:** An uploaded template still referenced by any saved lesson plan cannot be permanently deleted. Exported and approved lesson plans are not altered or orphaned just to remove a file. The deletion audit records only which school/user removed which item and the timestamp, not a copy of the original file or its R2 object key. No automatic bulk deletion, delete-on-archive, or deletion of uploaded scheme PDFs is introduced in this change.

## Official built-in Edusentia lesson-plan sheet (three teaching phases)

As of the NIS pilot, the **system-wide built-in PDF layout** follows the complete uploaded Ghanaian lesson-plan worksheet. Schools do **not** need to re-upload the worksheet or hand-map coordinates. A code-drawn high-resolution A4 form preserves the worksheet's arrangement and printable ruled areas:

- Centered school identification and **LESSON PLAN** title; Subject, Class and Week Ending; Day, Date, Period and Lesson.
- Separate **Strand**, **Sub-Strand**, **Indicator (code)** and **Content standard (code)**, followed by Performance Indicator, Core Competencies, Key words, T.L.R.(s) and Ref.
- The full five-row teaching-phase grid: **Phase 1: Starter**, **Phase 2: Main (new learning, including assessment)**, and **Phase 3: Plenary / Reflections**. The title reads **WEEK N LESSON PLAN**. For a multi-day week, the Day column shows each selected weekday and actual date, with its own Starter, Main, and Plenary in the next ruled row. Teaching-row heights are measured before printing. Two days share one page when they fit legibly; longer weeks or paragraphs continue onto numbered A4 pages as one downloadable PDF. Single-day lessons preserve the original five-row writing area.
- The original timetable, subject, class, source page and review status remain authoritative. The teacher can fill optional formal fields under the Week editor's **Official lesson-plan fields** section. Confirmed curriculum fields are copied into saved lesson plans; existing approved plans are not silently rewritten.
- The verified scheme indicator is **not** duplicated as an unverified content-standard code; any unavailable content-standard code, core competency or keyword remains blank for an authorized teacher to fill.
- Normal-length lessons produce **one A4 page**. A truly overlong section is marked for continuation and printed in full on separate page(s), never silently clipped. Optional explicitly selected, field-mapped school JPG/PNG templates remain supported.
- Existing template imagery is not published or reused globally; the built-in form is newly drawn using vector-like canvas rules that preserve crisp print quality. No additional Neon schema, Worker API, subscription or third-party AI service is needed.

## Curriculum-based planning suggestions (no AI charge)

- The **automatic** Week editor suggestions are generated locally in the teacher's browser from the scheme's verified topic/subject context. They do **not** call Cloudflare Workers AI and remain available while the school's AI switch is off.
- Three alternative pedagogical suggestions are available per topic. Repeated topics rotate activities by scheme week. Suggestions cover computing devices, Windows interface, mathematics, literacy, revision and assessment, with a general topic-based fallback for other subjects. The teacher must judge suitability and adapt each draft to the curriculum and class context.
- **Only** missing objectives, resources, activities and assessment fields are filled automatically on an *unconfirmed* scheme week. Existing saved text and confirmed weeks are never overwritten on page loading. No database write happens until the teacher presses **Save and confirm this week**.
- A new alternative is prepared only when explicitly requested, warns before replacing edits, and resets the visible verification checkbox. A teacher can decline the change or retain the existing wording. The server preserves the confirmed scheme, and existing lesson plans must be edited separately if the week is later revised.
- Suggestions do not assert that the PDF contained objectives or daily activities when only a topic was supplied. A blank/unparseable topic does not produce fabricated learning outcomes. Teacher confirmation is always required before the lesson generator can use the week.

## Security and AI cost controls

- Tenant and user context derive from authenticated Worker sessions, not client-supplied identity. Each privileged RPC verifies the session tenant matches the tenant identity stored in the isolated school database.
- Scoped SQL RPCs validate teacher class/subject assignments and school leadership permissions. Direct Worker table grants are revoked.
- File storage uses tenant/actor-prefixed random R2 object keys, file size checks, signature checks, SHA-256, private attachment downloads and SQL authorization checks.
- Teaching resources are never served from public bucket URLs.
- The AI binding uses a Cloudflare Workers AI model, not a claimed local model. Leadership explicitly enables AI drafting. This may incur inference charges. Requests are limited to **20 drafts per teacher per UTC database day** and take only a confirmed scheme week, class/subject names and a short optional teacher focus. Do not upload pupil personal information to scheme text or AI prompts.
- Generated text may be inaccurate. Teachers must check all content against the scheme before saving.
- Built-in lesson-plan PDFs now have a centered institutional heading, consistent A4 margins, a two-column lesson metadata table, curriculum/teaching/assessment groups, justified multi-line paragraphs, unbroken continuation pages and 260 dpi printing quality. Long entries are carried onto additional pages rather than truncated. Custom mapped JPG/PNG templates still receive the original mapped front sheet followed by complete, readable lesson details. Existing saved plans and review approvals are not rewritten by a PDF formatting release.
- PDF rendering and scheme text extraction are client-side. The PDF.js library and worker are served **from the Edusentia site itself** and cached in the PWA. The worker is staged during CI/release builds only after its SHA-256 matches the preserved Supabase baseline copy (`feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b`); it is never fetched from a third-party CDN when a teacher uploads a scheme. The committed certified worker placeholder was empty and must not be used as a runtime file. When building a release, run `node scripts/stage-teacher-pdfjs.mjs --with-worker` before publishing the frontend.

## Required order for tenant migration installation

Run the existing `database/reference-compat/install-operational-parity.sh` against each approved Neon tenant database and the tenant template following a backup and migration rehearsal. It now includes:

1. `0089_teacher_planning_library.sql`: base tables and RLS.
2. `0090_teacher_planning_library_api.sql`: verified lesson-plan workflow RPC.
3. `0091_teacher_library_resources_ai_archive.sql`: resource tables, AI opt-in and quota, archived-plan audit, additional RPC.

The migrations intentionally **do not** target Supabase. Do not point `TARGET_DATABASE_URL` at the Supabase reference project.

## Deployment checklist

- [ ] Verify current database schema on a disposable Neon test branch; execute all three migrations, confirm grants and authenticated RPC responses.
- [ ] Verify current user roles, academic periods, subject assignments and school tenant isolation.
- [ ] Verify R2 bucket permissions, upload MIME checks, file ownership and cross-tenant access rejection.
- [ ] Confirm Cloudflare Workers AI binding, billing authorization, model availability and opt-in controls.
- [x] GitHub Actions runs `npm run check:worker`, `npm test` and `wrangler deploy --dry-run --outdir dist-validation`. The Worker bundle compiles without deploying or needing Cloudflare credentials.
- [ ] Verify Pages build stages the pinned PDF.js library, then perform actual browser tests against a **staging** Worker.
- [ ] Exercise teacher upload, confirmed weeks, timetable slots, draft generation, AI suggestion, submission, principal review, PDF layout export, archive, CSV and mobile layouts.
- [ ] Tenant-template release path: the existing `database/tenant-template/install.sh` and `scripts/update-parity-tenant-template.sh` temporarily enable connections, apply `install-operational-parity.sh` and relock the protected `edusentia_tenant_template`. Confirm this procedure succeeds with authorized maintenance credentials. Do **not** connect to or unlock the template ad hoc. The existing `scripts/update-isolated-operational-tenants.sh` handles active school databases.
- [ ] Take verified Neon backup/snapshot; migrate explicitly approved tenant databases; deploy the Worker and GitHub Pages after QA.
- [ ] Monitor errors and role access after cutover; preserve original data with a reversible forward-fix plan.


### Weekly records and legacy compatibility

For newly generated plans, a single tenant-scoped lesson-plan record covers each confirmed scheme week and assigned class/subject. The teacher edits the distinct daily phases inside that record, submits it once, and the Principal reviews the full week. Timetable dates and periods remain explicit in each day's data. The existing database access controls, confirmed-week requirement, and term-date validation still apply.

Older releases may have stored a separate record per teaching session. The Weekly Plans list groups these historical records for convenient weekly PDF export, but their original statuses, audit trail and individual approval controls remain unchanged. Grouping never deletes or silently rewrites an approved historical record. For any multiple-day PDF, the built-in Ghana Primary/JHS form is used instead of stamping separate days onto a single mapped image template.

**Known limitation:** Cloudflare AI suggestions operate on request in a lesson editor or within one teacher-reviewed weekly draft, with separate generated activity flows for each day. This is not an unattended, server-side bulk-generation queue. Such a queue should be built separately with explicit job processing and operational quotas if required. OCR for scanned schemes is also not included.
