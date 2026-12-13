# Nipe report-card template transition: preserve, verify, replace (never delete first)

**Scope:** Private owner-controlled Nipe Basic 1–6 PDF in School Settings. Source-only development in draft PR #301. This document does not approve a production deployment or template mutation.

## Why not remove the existing design?

The existing uploaded report-card PDF is an active, tenant-restricted school configuration object. Removing the assignment may interrupt the current renderer and return the class range to a different fallback layout. The correct transition is **download backup → verify currently assigned bytes → compare against owner reference → owner-approve the new design → replace in place → verify both print and download**. No need to click **Remove design**.

The current owner's uploaded target is the one-page A4 PDF, SHA-256:
`ea2f872c368fdec4322d67cbc3a773945ebaa6663ab12e9753eecea903bd02ec`.
The original PDF remains private and is **not** committed to GitHub or published.

## School administrator workflow after a protected release

1. Sign in to Nipe as an authorized School/System Administrator.
2. Open **School Settings → Uploaded Report Card Designs → Basic 1 to Basic 6**.
3. Click **Download** to keep a local copy of the previously approved PDF.
4. Click **Verify A4 match**. The read-only button retrieves the authenticated school R2 file and hashes its bytes locally in the browser. The result is shown in the same card; no data is uploaded or altered by verification.
5. If **Verified**, keep the assignment unchanged. The source is byte-for-byte the same as the owner-approved template.
6. If **Different approved design**, **keep it** while preparing the approved replacement; do not click **Remove design**. Select *Basic 1 to Basic 6* and use **Replace uploaded design** with the approved target PDF only after the owner accepts the new layout.
7. If **Integrity warning** (the downloaded bytes differ from the database's recorded checksum), do **not** delete or replace automatically. Investigate the recorded object/version with owner-protected authorization first.
8. After deliberate replacement, click **Verify A4 match** again and check a draft Basic 3 preview, an approved/published version, student photo present/absent, PDF download, actual A4 print, QR and signature behavior.
9. Do not reissue, overwrite, or modify any historical published report PDFs or report-score records as part of the template transition.

## Draft software behavior

- The verified new hash enables the canonical design's exact protected header/illustration and generic grading footer. Only the permitted static regions are copied; the sample student's name, marks, signature and demonstration QR must never appear as live values.
- An **older assigned PDF checksum or missing checksum** preserves the existing approved legacy report-rendering path. The owner retains a working report print until the new design is deliberately assigned.
- A claimed matching checksum followed by a **real file byte mismatch** fails closed as an integrity problem, never silently overrides the file or downgrades provenance.
- Other schools retain their own branding, their own grading-scale data, and the system-wide A4 design contract. Nipe's private source art is never sent to other tenants.

## Verified access limitation

A read-only inspection of the live Nipe tenant using connected Neon confirmed the `report_card_templates` table and the `list_report_card_templates()` certified function exist. The connected Neon role is **not authorized to SELECT** the protected template rows directly (SQLSTATE `42501`), so the precise currently assigned PDF checksum has **not** been established remotely in this chat. This is an appropriate permission boundary, not evidence that the uploaded PDF is missing. The new authenticated UI check supplies the missing user-authorized verification when released.

## Release conditions

Draft PR #301 remains unmerged until Node/browser/visual tests pass, the original owner's A4 source is confirmed, and the existing frozen platform billing/applicant source integrity guard is reconciled by owner-protected procedure. Do not disable or bypass that guard. Production school documents, Android/Windows downloads and Paystack must remain unchanged.
