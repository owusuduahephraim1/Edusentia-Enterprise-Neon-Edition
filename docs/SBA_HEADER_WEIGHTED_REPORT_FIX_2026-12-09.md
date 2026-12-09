# SBA pilot selectors, weighted report display, and workspace header stack

**Date:** 9 December 2026
**Scope:** Source changes and synthetic Chromium tests ONLY. No production database, Nipe student record, mark, academic policy, Cloudflare deployment, Paystack configuration or login changes are authorized by this pull request.

## Supabase baseline reviewed first
The preserved read-only Supabase reference archive `Edusentia-Enterprise-supabase repository.zip` under the Library's `/Edusentia-Enterprise/Core Reference/Supabase/` was inspected. In `app.js`, `reportSubjectRow` renders editable **raw_score** values with per-component `maximum_score` and `weight`, and `recalculateSubject` computes weighted totals from raw/max × weight. That baseline remains unchanged. The Neon edition's SBA pilot is a separate controlled feature layered over the certified report-card RPC.

The current Neon `public.get_report_editor` RPC returns **both** `raw_score` and `weighted_score` per component, plus the maximum and percentage weight. No schema migration is required for the read-only weighted presentation.

## Fix A: new pilot scope selectors
When an administrator has an already enabled pilot and selects **Add pilot scope**, the UI previously still filtered `currentAssignments()` to approved scopes. The subsequent `chooseDefaults()` reset an unapproved Basic 4 or alternative subject back to the first approved Basic 3 subject. The fix limits the approved-scope filtering to the **actual score register**, while administrative management mode uses the full set of *assigned* class/subject pairs. Every class/subject change still clears the old approval preview; the existing scheme-signature and MFA-controlled backend authorization remain intact.

## Fix B: top of page banner above white status / notification toolbar
A new global presentation-only `enterprise-sticky-headers-v8.css/js` docks the **actual existing** blue branded page banner above the white topbar, across school staff and the Platform Super Admin. The original header node moves into a sticky dock without cloning, preserving interactive buttons, events and focus. The white bar stays pinned immediately below with measured responsive offset. Mobile uses compact E mark, accessible action row and no forced horizontal page overflow. Hidden/no-banner route changes clear the dock. The existing full-height Platform Licensing header exception is intentionally left undocked so it does not obscure billing details. Dialogs retain their top-layer priority.

## Fix C: SBA to Report Cards display-only weighting
The teacher continues to enter raw marks in the SBA register; `save_report_card` still writes only manual/non-SBA raw scores. For a subject managed by an approved SBA scope, the Report Card subject-results editor now displays the **server-provided weighted_score**, not the raw marks. Example: TEST1 20/20 × 10%=10; TEST2 20/20 ×10%=10; GROUP 38/40 ×20%=19; PROJECT 13/20 ×10%=6.5; subtotal 45.5. The rendered input clearly labels the component as `Weighted / weight`, is disabled and read-only, and offers a tooltip showing the original raw source.

There is **no automatic transformation of saved raw marks**, no change to total or grading RPC, and no PDF template rewrite. The legacy manual Report Card edit mode continues using raw score values for editable components.

**Known data limitation:** The existing report editor's SQL projection coalesces absent component score entries to zero, so the Report Card cannot always distinguish a recorded zero from a missing score. This PR does not fabricate entry-completeness information or add a database migration. The SBA register remains the authoritative place to distinguish missing from recorded zero. A later reviewed RPC addition may expose score-entry presence if the product requires that distinction in report preview.

## Verification and release safety
- Chromium synthetic SBA test now chooses an unapproved Basic 4 and a different subject in Basic 3, verifies both remain selected, invalidates the prior preview and sends the exact requested selection to the preview endpoint.
- Chromium report-card test checks 20→10, 20→10, 38→19 and 13→6.5 in the rendered cells, confirms they remain disabled, and confirms saving report comments never resubmits SBA marks.
- Chromium responsive v8 test checks teacher/principal/system admin and Platform header ordering, topbar offsets, action listeners, rerenders, mobile widths and nonsticky licensing exception.
- Existing v7 sticky and report editor regressions remain in CI. Versioned app and service-worker assets force a safe shell refresh when a later authorized deployment happens.
- **Production release remains a separate protected decision.** Do not automatically merge/deploy to `app.edusentia.com` or modify Nipe data based only on PR CI. Follow the current authorized owner release gate and verify live UI as non-destructive read-only UAT after deployment.
