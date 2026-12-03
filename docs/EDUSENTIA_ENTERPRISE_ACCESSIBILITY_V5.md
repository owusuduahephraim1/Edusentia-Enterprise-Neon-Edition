# Edusentia Enterprise Interface | Phase 5 cross-role accessibility
**3 December 2026 | Controlled, presentation-only follow-up to merged Phase 4**

## Purpose and certified reference
Keep the professional SBA-inspired look coherent for Platform Super Admin, school System Admin, Principal, Class/Subject Teacher, Finance, Parent/Guardian and Student, without changing their separate authorizations or operational workflows. The repository's certified reference is `reference/certified-ui/`, indexed in `docs/CERTIFIED_UI_PARITY.md`. The certified `style.css` uses toast/status patterns that are already represented in Neon. Live access to the independent Supabase source was not available in this pass; the repository's stored certified reference was reviewed instead. This is **not** a live functional Supabase parity certification.

## Changes
- One small `enterprise-accessibility-v5.css` layer loads last in both `frontend/index.html` and `frontend/platform-saas-admin.html`. School and platform content regions use visible keyboard focus outlines; authenticated dialogs also receive a shared outline, without changing focus management or action handlers.
- Long status text wraps in existing messages, errors and feedback. Existing transient success fade timers remain authoritative, and errors are not automatically dismissed.
- Small-device toast placement honors the safe-area inset and avoids cutting off messages. Record tables keep their deliberate local horizontal scrolling.
- Reduced-motion and forced-colors media queries preserve accessibility preferences.
- Service Worker pre-caches the new CSS alongside existing v53 shell entries. Changing the service worker source triggers a fresh installation of the expanded shell, while cached legacy assets retain their existing paths.
- Chromium smoke uses four synthetic role/viewport scenarios for keyboard focus, readable feedback, viewport overflow and reduced motion. All examples contain fabricated labels and no production student or tenant information.

## Safety and release
No modification to Supabase, Neon, SQL migrations, Cloudflare Worker, finance ledger, SBA grading, report publication, tenant limits, payment data, user roles, authentication, session rules, modal confirmation handlers, or PDF rendering. The new CSS is scoped to authenticated workspace surfaces; public verification, public website and login designs are outside this release. Use CI plus a screenshot review before merge; validate a Super Admin and at least one school session after deployment. Reversal is removing the v5 link and service-worker entry.

## Known limitations
Automated Chromium cases are **synthetic visual tests**. They cannot certify live keyboard journeys, WCAG conformance, authenticated permissions, mobile native wrappers, or payment processing. A later role-by-role audit should include genuine authorized sessions, visible focus through every navigation section, error recovery, Android WebView and Windows desktop behavior.
