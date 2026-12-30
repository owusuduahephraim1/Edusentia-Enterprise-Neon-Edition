// Refresh the verified public school identity on school and platform screens.
// Refresh family report weights and SHS credit guidance.
// Refresh SHS assessment schemes and term-specific A4 report rendering.
// Refresh school wallet status guidance and approval steps.
// Refresh school administrator payment workspace and wallet setup.
// Refresh the accountant overview without duplicate payment reconciliation.
// Refresh accountant reconciliation cards and expandable payment register.
// Refresh the accountant Online Payments ledger and sidebar review count.
// Refresh shared accountant registers and term account actions.
// Refresh assignment cards and teacher registers.
// Refresh the assigned teacher day, registers and subject cards.
// Refresh the universal term SBA editor.
// Refresh shared Class Teacher and Subject Teacher content.
// Refresh the Principal Insights view and class performance register.
// Refresh Principal content, academic charts and register layouts.
// Refresh ten-record pagination for school portals.
// Refresh shared school identity header and Principal navigation, 2026-12-25.
// Reference-parity front/back ID-card rendering refresh, cache generation v40.
// Includes the QR renderer and enterprise ID-card workspace in the deployed shell.
// Staff & HR now uses the native shell route for Principal and System Administrator responsive workspaces.
// Student, Parent or Guardian, and Accounts Office navigation now follows the certified extension-navigation contract.
// System Administrator Accounts Office Staff directory navigation is restored, and report-card design files are separated from class-range summaries.
// Starter template controls now show an upgrade notice, and every click keeps exactly one active navigator.
// Academics Assign Subjects now uses certified checkbox class/subject assignment selectors.
// Class Subject Assignments now groups one teacher into compact class and subject counts, with an optional expanded list.
// Backup & Restore runtime repair: stable Worker secrets, resilient backup reads, and larger status icons.
// Manage Teacher Assignments now supports edit, remove/archive, delete inactive assignments, and assign-more parity.
// Commercial plan tiering v2 is active in the Upgrade Plan workspace and entitlement cache.
// Backup & Restore now provides one-tap manual ZIP backups for every plan, Weekly/Monthly automation for Professional and Enterprise, and protected ZIP restore with a pre-restore safety backup.
// Backup manual execution now uses resilient batched Neon reads, stable Worker encryption secrets, stale-job recovery, and the shared centered dashboard icon treatment.
// System-wide statistic icons now preserve the certified Supabase centered geometry without label styles overriding icon layout.
// Registration-success WhatsApp/SMS action release: refresh the live onboarding shell.
const CACHE = "edusentia-neon-v58-short-student-aliases-v1";
// Keep the certified v58 cache name. A changed service-worker file and the
// versioned theme assets in SHELL still trigger an installation/cache refresh.
// Refresh the shared six-row workspace pagers on existing installations.
// Refresh effective MoMo availability labels without caching callbacks.
const SHELL = ["./settlement-setup.js?v=1","./school-admin.executive.js?v=20261228-1","./checkout.js","./checkout.css","./","./school-admin.css?v=1","./school-admin.js?v=1","./index.html","./verify-card.html","./verify-card.css","./verify-card.js","./about.html","./support.html","./privacy.html","./terms.html","./info-pages.css","./config.js","./api-client.js","./archive-records.js?v=0118","./archive-records.css?v=0118","./guardian-workspace.css?v=1-my-account-1-shs1","./guardian-workspace.js?v=20261224-fee-balance-v2-my-account-1-shs1","./native-smart-push-optin.js?v=20261214-mobile-readiness-ui-only","./app.js?v=20261203-mobile-nav-v6-native-turnstile-20261211-v3-desktop-shs1","./password-visibility.js?v=20261213-eye-v1","./password-visibility.css?v=20261213-eye-v1","./native-document-downloads.js","./parity-common.js","./teacher-planning-library.js?v=20261203-academic-roles-v3","./ghana-standards.js?v=20261202-nursery-ui-v1","./ghana-standards.css?v=20261202-nursery-ui-v1","./teacher-planning-pdf.js?v=20261202-weekly-days-v6","./teacher-planning-library.css?v=20261130-unified-loader","./sba-scores.js?v=20261211-schoolwide-fivecolumn-v1-20261213-route-recovery","./sba-scores.css?v=20261211-sba-review-compact-v2","./enterprise-design-system.css?v=20261203-enterprise-ui-v1","./enterprise-workspace-sky-theme.css?v=20261213-workspace-sky-v1","./users-access-responsive-v1.css?v=20261215-users-directory-no-xscroll-v1","./assets/edusentia-workspace-sky-v1.svg","./enterprise-admin-detail.css?v=20261203-admin-detail-v2","./enterprise-academic-roles-v3.css?v=20261203-academic-roles-v3","./enterprise-finance-family-student-v4.css?v=20261203-family-finance-v4","./enterprise-accessibility-v5.css?v=20261203-accessibility-v5","./enterprise-sticky-headers-v7.css?v=20261203-sticky-v7","./enterprise-sticky-headers-v7.js?v=20261203-sticky-v7","./enterprise-sticky-headers-v8.css?v=20261210-mobile-compact-v1","./enterprise-sticky-headers-v8.js?v=20261209-sticky-v8","./assets/vendor/pdfjs-3.11.174.min.js","./assets/vendor/pdfjs-3.11.174.min.js?v=20261203-pdfjs-recovery-v3","./assets/vendor/pdfjs-3.11.174.worker.min.js","./parity-academics.js","./parity-students.js?v=20261210-short-alias-v1","./parity-teachers.js","./parity-principal.js","./parity-timetable.js","./report-card-workspace-menu-v9.css?v=20261204-report-menu-v9","./report-card-subject-cards-v10.css?v=20261209-no-horizontal-scroll-v10","./student-directory-viewport-scroll-v1.css?v=20261210-short-alias-v1","./report-card-workspace-menu-v9.js?v=20261204-report-menu-v9","./parity-reports.js?v=20261209-subject-cards-v10","./official-report-card-template.js?v=20261203-pdfjs-recovery-v3","./canonical-report-card-v1.js?v=20261213-owner-a4-v1","./parity-audit-security-finance.js","./parity-operations.js","./assets/transcript/fonts-v1.json","./official-transcript-pdf.js?v=20261224-colour-notice-v3","./edusentia-billing.js?v=20261204-school-billing-v1","./edusentia-billing.css?v=20261204-school-billing-v1","./parity-enterprise-workspaces.js?v=20261224-transcript-removal-v1","./tenant-class-teacher-workspace-parity-v1.js","./tenant-attendance-register-pdf-v1.js","./tenant-principal-attendance-navigator-v1.js","./style.css?v=20261202-nursery-ui-v1","./r37-final-ui.css","./neon-edition.css","./manifest.webmanifest","./assets/edusentia-mark.svg","./assets/public-terms-trust.webp","./assets/public-privacy-security.webp","./assets/public-support-guidance.webp","./assets/public-about-education.webp","./assets/edusentia-startup-blue.avif","./assets/school-logo.png","./assets/vendor/jszip-3.10.1.min.js","./tenant-r40-product-fixes.js?v=20261224-finance-family-v1","./tenant-r40-v9-list-resilience.js","./accountant-content.css?v=3","./accountant-content.js?v=3","./tenant-accountant-parent-follow-up-v1.js?v=20261224-guardian-links-v1","./tenant-accountant-parent-follow-up-v2.js","./tenant-user-credential-actions-v2.js","./tenant-user-credential-actions-v3.js","./tenant-backup-r2-download-v1.js","./tenant-backup-r2-download-core-r42-v18.js","./tenant-teacher-subject-summary.js","./tenant-teacher-subject-summary-v2.js","./platform-admin.html","./platform-saas-admin.html","./platform-api-client.js","./platform-admin.js","./platform-workspace.js?v=executive-2","./platform-workspace.css?v=executive-2","./platform-saas-admin.js?v=platform-licensing-flow-v1-paid-reissue-20261211-live2-ghs-pricing-20261213-activation-mail-1-workspace-1","./license-renewal-centre.js?v=renewal-layout-v2-workspace-1","./license-renewal-centre.css?v=renewal-hero-flow-v3","./platform-saas-admin.css?v=platform-global-loader-v2","./platform-r40-mobile.css","./workspace-canvas.css","./r40-v9.css","./platform-r40-v9-mfa-resilience.css","./platform-r40-v9-list-resilience.css","./assets/vendor/qrcode-1.0.0.min.js","./register.html","./register.js","./admin-setup.html","./admin-setup.js","./neon-supabase-compat.js","./finance-enterprise.css","./finance-core.js","./finance-payroll.js","./finance-accounts.js?v=20261224-fees-v2","./finance-professional-receipts.js","./finance-portals.js","./finance-invoices-v1.js","./tenant-accountant-dashboard-v1.js?v=20261224-account-content-v1","./tenant-accountant-student-roles-v2.js?v=shs1","./tenant-accountant-student-submit-v3.js?v=20261230-directory-v3","./tenant-user-access-linkage-v4.js?edusentia=neon-directory-20261215-v2","./tenant-hr-staff-v1.js","./tenant-student-services-v1.js","./tenant-student-services-actions-v1.js","./tenant-student-portal-v1.js?v=shs1","./tenant-student-portal-v2.js","./tenant-student-portal-v2-refinements.js","./tenant-institution-academics-loader-v1.js","./public-finance.js?v=1","./public-finance.css?v=1","./shs-paths.css?v=20261229","./shs-paths.js?v=20261229","./tenant-institution-academics-v1.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin || e.request.method !== "GET") return;
  // Never store payment references in Cache Storage or replay a cached callback.
  if(/\/payment-return(?:\.html)?\/?$/.test(url.pathname))return;
  const liveCodeAsset=e.request.mode==="navigate"||["document","script","style","worker"].includes(e.request.destination)||/\.(?:json|webmanifest)$/i.test(url.pathname);
  const networkRequest=liveCodeAsset?new Request(e.request,{cache:"no-store"}):e.request;
  e.respondWith(fetch(networkRequest).then(r => {
    const copy=r.clone();
    caches.open(CACHE).then(c => c.put(e.request,copy));
    return r;
  }).catch(async () => {
    const cached=await caches.match(e.request);
    if(cached)return cached;
    // Offline navigation may use the application shell. Scripts and workers
    // must NEVER receive HTML as a substitute for missing JavaScript.
    if(e.request.mode==="navigate")return await caches.match("./index.html")||Response.error();
    return Response.error();
  }));
});
