# Optional Principal Approval for Report Card Publication
Date: 13 December 2026
Status: Feature branch only, pending test and owner-protected production release.

## Required teacher workflow
The assigned Class Teacher can submit a completed draft/returned report for Principal review, or publish it directly if the school has selected Optional Principal Approval. An approved report still uses the original Principal-approved publication path. Principal review remains available, including comment validation, approval, and return. Subject Teachers and nonassigned Class Teachers cannot directly publish.

## School policy and authorization
The System Administrator configures **System Settings > Report Card Publication Policy** as **Optional** (the default for existing and newly provisioned school tenants) or **Mandatory**. The setting is held in the current tenant's existing app.tenants.settings JSONB, changed only through a school-admin route requiring MFA, and audited through audit.record_auth_event. No licensing or billing policy is changed.

A direct publication is allowed only for draft/returned reports, only when the policy is Optional, only for the assigned Class Teacher, and only if required scores, subject results and the saved teacher comment are complete. The existing deadline checks, sensitive-access requirement, optimistic version check and report-write guards remain. This is enforced by the Neon SQL transition function, not by UI trust.

## Publication provenance and PDFs
The report_publications.approval_method records `teacher_direct` or `principal_approved`. Direct publication explicitly leaves Principal approval metadata null. Every publication retains a workflow event, a revision snapshot and the authorized actor. When a Class Teacher publishes directly, the Principal also receives an in-system notification; the existing guardian publication notifications remain unchanged. Future policy changes do not change historical reports. The Nipe official report PDF does not render a Principal signature or the phrase digitally signed by the Principal for direct publications; it identifies a Class Teacher publication without Principal approval. Existing QR verification and genuine school document handling remain unchanged.

Bulk **Submit class reports for approval** only processes complete draft/returned reports. Bulk **Publish eligible class reports** publishes approved reports normally and, where Optional is enabled, can also directly publish completed draft/returned reports when initiated by the assigned Class Teacher. Any individual failures are reported and the failed rows stay unchanged.

## Acceptance and release gates
1. Run the Node tests including optional-principal-report-approval.test.mjs, the TypeScript Worker check and the SQL PostgreSQL 17 migration against a disposable synthetic-data tenant.
2. Test assigned/nonassigned Class Teacher, Subject Teacher, Principal and System Administrator authorization for both Optional and Mandatory school policies, including tenant isolation, MFA and locked terms.
3. Verify incomplete scores/comment rejection, single and bulk submit/approval/publication, audit events, publisher, status, revision and publication PDF/QR paths. Check direct PDFs contain no Principal signature or false approval.
4. Verify policy changes preserve historical publication revision and approval_method, and that mandatory-mode schools cannot be bypassed by bulk or direct RPC.
5. Run the project owner-protected schema and Worker release with prior serving-version rollback. Do not trigger the generic production Worker workflow: repository source cannot safely replace the protected live Paystack checkout version. Deploy the compatible Worker/migration before the frontend. Do not modify Nipe or any other live tenant until the release gates pass.

This branch and pull request make no live changes to Neon tenant data, Cloudflare Worker, GitHub Pages or Paystack.

## Protected production rollout implementation (no automatic activation)

The owner-protected GitHub Actions workflow is `.github/workflows/report-approval-production-release.yml` and is named **Optional Principal Report Publication Release (OWNER-PROTECTED)**. Its pull-request job runs synthetic PostgreSQL 17 acceptance and tests authorization/production gating, but never receives or uses production credentials.

Production requires the GitHub owner to dispatch this workflow **from main** with the exact confirmation `AUTHORIZE_OPTIONAL_REPORT_APPROVAL_RELEASE`, then approve the protected `paystack-live-verification` environment as GitHub requests. It refuses reruns triggered by a different actor, feature-branch dispatches, missing protected credentials, a concurrent Cloudflare release or an unexpected serving Worker. The release is pinned to the final owner-approved self-service password-reset production version from GitHub run #49049412468, attempt 1, and verifies that Paystack Live checkout, platform email and school reset are all enabled before touching the tenant schemas.

The release first audits isolated tenant identity/schema in the production Neon control plane. Only after these read-only checks pass does it apply the additive `0105_optional_principal_report_approval.sql` migration to registered isolated-ready school databases, preserving academic row baselines. It then updates the locked, empty future-tenant template and relocks it, including on failure. No existing report is published, altered or deleted by the schema migration.

The candidate Worker is constructed by `scripts/report-approval-frozen-candidate.mjs`, which requires the frozen approved commerce route to be identical to the current reviewed route after removing the single policy handler. It cannot incorporate unrelated current-main Worker differences. The version uploads with **zero live traffic**. Its immutable Paystack/email/reset/secret/R2 binding inventory is compared with the currently serving Worker before 100% promotion; unexpected differences refuse the release. A failed promotion or post-deployment acceptance triggers rollback to the immediately preceding verified live version, not a checkout-disabled historic Worker.

Only after successful tenant/schema migration and Worker promotion does the workflow publish and verify the current approved GitHub Pages frontend. Its deployment is similarly protected by the `github-pages` environment and full frontend tests. A merge alone must **never** run generic `deploy-worker.yml`, which intentionally refuses to overwrite the commercial live Worker; if it triggers on main, its deny outcome is expected until the owner-protected release is executed.

At the time of this document, **no production deployment has been triggered by the pull request or its CI checks**. Production status requires verifying the completed owner-protected workflow, approved environment gate and serving Worker/Pages versions, followed by a real authorized Class Teacher/Principal school-role acceptance.
