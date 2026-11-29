# Teacher Library, Neon Edition

**Status:** development feature, draft PR #55. Not deployed to tenant production databases or the public Worker. Supabase is a read-only certified baseline; the migrations below apply only to **Neon isolated tenant databases**.

## Workspace layout

- **Overview:** schemes, curriculum verification, lesson sessions, reviewer queue, resource counts and quick links.
- **Schemes of Learning:** teacher-uploaded PDF schemes, text extraction, source-page tracking and explicit week confirmation. The principal has a school-wide register.
- **Lesson Plan Generator:** term-boundary and timetable-aware drafts for a selected range of verified curriculum weeks and chosen teaching days. Each date/session is saved independently.
- **Weekly Plans:** editable drafts, reviewer feedback, submission, PDF export, approved-plan archive.
- **Teaching Resources:** R2-backed worksheet, reading, assessment and teaching-aid files. PDF/JPG/PNG/TXT, maximum 10 MB; resource category, class/subject scope, owner, visibility and archive.
- **Submission & Review:** principal and administrator review of submitted plans; teachers can revise returned drafts.
- **Reports & Activity:** status/subject counts, CSV report (formula-safe cell escaping), school-scoped audit actions.
- **Settings:** school leadership must enable the Library before teachers can write. Library and AI drafting are **disabled by default**. AI requires a separate explicit opt-in.

## Teacher workflow

1. Select academic year, term, assigned class and subject.
2. Upload a scheme PDF, then verify the extracted weekly topics against the source. Scanned PDFs are **not** OCR'd; manual entry is provided.
3. Review teaching weekdays. Timetable entries preselect weekdays when available. Generate session drafts for the verified weeks.
4. For weekly AI preparation, set the first and final week to the same confirmed week and choose **Prepare week with AI**. Generate suggestions, edit the period-specific drafts, then save the reviewed sessions. Existing sessions are preserved. A partial set can be saved after a quota or service interruption. Edit each lesson. If the school explicitly enabled AI, use **Suggest with AI** in the lesson editor to obtain optional activity/assessment suggestions. Suggestions are never saved automatically and do not override the confirmed scheme topic or objectives.
5. Upload a PNG/JPG in Teaching Resources (leadership uses Settings). Select fields and draw boxes on the form, then save that template version. Mapped exports include the completed form and a full lesson-details sheet for overflow. Export each plan in A4 format.
6. Submit for principal approval, address any returned feedback, and archive approved plans to retain history.

## Security and AI cost controls

- Tenant and user context derive from authenticated Worker sessions, not client-supplied identity. Each privileged RPC verifies the session tenant matches the tenant identity stored in the isolated school database.
- Scoped SQL RPCs validate teacher class/subject assignments and school leadership permissions. Direct Worker table grants are revoked.
- File storage uses tenant/actor-prefixed random R2 object keys, file size checks, signature checks, SHA-256, private attachment downloads and SQL authorization checks.
- Teaching resources are never served from public bucket URLs.
- The AI binding uses a Cloudflare Workers AI model, not a claimed local model. Leadership explicitly enables AI drafting. This may incur inference charges. Requests are limited to **20 drafts per teacher per UTC database day** and take only a confirmed scheme week, class/subject names and a short optional teacher focus. Do not upload pupil personal information to scheme text or AI prompts.
- Generated text may be inaccurate. Teachers must check all content against the scheme before saving.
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

**Known limitation:** Cloudflare AI suggestions operate on request in a lesson editor or a teacher-reviewed weekly batch. This is not an unattended, server-side bulk-generation queue. Such a queue should be built separately with explicit job processing and operational quotas if required. OCR for scanned schemes is also not included.
