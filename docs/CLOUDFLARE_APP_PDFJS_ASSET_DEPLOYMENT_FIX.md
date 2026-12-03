# Cloudflare application PDF.js vendor asset deployment correction
**Date:** December 3, 2026  
**Target:** Nipe International School report-card PDF generation at `https://app.edusentia.com/`

## Verified root cause

The authenticated report-card preview consistently returned a JavaScript-library error. Public read-only HTTP inspection of both the existing `app.edusentia.com` custom host and GitHub Pages showed:

- `https://app.edusentia.com/assets/vendor/pdfjs-3.11.174.min.js` returned the **Edusentia application HTML** rather than certified PDF.js JavaScript.
- `https://app.edusentia.com/assets/vendor/pdfjs-3.11.174.worker.min.js` also returned the **application HTML**.
- The equivalent GitHub Pages library URL returned the actual certified PDF.js JavaScript.
- The repository's `frontend/assets/vendor` originally contained only JSZip and QRCode. The certified PDF.js main file existed **only in the preserved reference directory**; its worker was an empty placeholder there. GitHub Actions staged the checked PDF.js main file and verified worker into the *temporary GitHub Pages deployment workspace*, not into the repository's `frontend` source used by the **separate Cloudflare Pages `edusentia-app` project**.

The previous GitHub Pages-only deployment gate did not verify the custom-domain production app and therefore marked releases successful despite this missing runtime dependency.

## Correction

The existing staging script `scripts/stage-teacher-pdfjs.mjs --with-worker` was run in a restricted GitHub Actions feature-branch job, verified the worker against its preserved SHA-256 (`feabdf309770ed24bba31a5467836cdc8cf639c705af27d52b585b041bb8527b`) and compared the main library byte-for-byte with the preserved certified Supabase version. It then **committed both files** in `frontend/assets/vendor/` so Cloudflare Pages' Git-connected deployment source actually contains the PDF.js runtime.

The temporary one-time bootstrap workflow was removed from the final branch. Future builds can use the checked-in assets or continue to verify them through the existing script.

Added `tests/cloudflare-app-pdfjs-release.test.mjs` for local vendor-file integrity, script ordering, service-worker asset caching, and application-host config. Added `.github/workflows/verify-cloudflare-app-pdfjs.yml`, which verifies the **actual live** `app.edusentia.com` library and worker response bodies by SHA-256 after merging into main. A SPA fallback of HTML content cannot pass this gate even if it returns HTTP 200.

## Operational limits

This change has no impact on student assessment marks, SBA conversions, report design templates, existing reports, identity/authorization, PostgreSQL/Neon, Cloudflare R2, or principal signatures. Do not re-upload the school template to fix missing application JavaScript.

The versioned local PDF.js preload and on-demand recovery introduced earlier remain in place, but the primary fix is ensuring the **live production application serves real JS assets**. The deployment is not accepted until the custom-domain gate passes. A real authenticated school Print / Save PDF is a separate final acceptance check.

## Rollback

If necessary, revert the two checked-in vendor assets and the custom-domain asset gate together, retaining the independent certified staging code and school data. Reverting this correction is likely to restore the missing-library failure on the Cloudflare Pages app and should not be used as a workaround.
