# Edusentia: owner-only decisions for completing production
Prepared 7 December 2026. This is a decision worksheet, NOT authorization to release or a claim that unverified requirements passed.

## A. School-data restoration and custody
- [ ] Approve a new private, isolated Neon and R2 recovery environment for the exact Nipe December 6 encrypted backup, without modifying production records.
- [ ] Confirm the school-data custodian, permitted temporary storage and retention/deletion policy.
- [ ] Authorize use of the EXISTING production backup-encryption key through an appropriately protected execution channel; never extract or post the secret or send it through chat.
- [ ] Confirm the controlled recovery test window and who can sign its privacy/audit acceptance.
Owner approval/date: _______________

## B. Business email and transactional notifications
- [x] **Latest owner selection:** Zoho Mail Lite 5 GB for exactly ONE account, info@edusentia.com. No support@ account or alias authorized. The owner still needs to complete Zoho checkout, account/domain verification and owner-level DNS consent.
- [ ] Approve the provider-generated MX, SPF, DKIM and DMARC records without disrupting existing app or verification DNS.
- [ ] Authorize a production Resend transactional sender under the previously tested notify.edusentia.com domain and protected production secret provisioning. No raw key in chat.
- [ ] Identify a controlled recipient inbox and approve one non-sensitive transactional email and synthetic single-use applicant link test.
Owner approval/date: _______________

## C. Paystack real merchant and financial decisions
- [ ] Confirm LIVE Ghana Paystack merchant ownership, onboarding/KYC and settlement account through Paystack's secure dashboard.
- [ ] Approve the actual six GHS subscription plan and period prices and effective dates (NOT the synthetic TEST price).
- [ ] Approve legal terms, refunds, chargebacks, disputes, invoices, taxes and privacy/retention policy with the appointed finance owner.
- [ ] Authorize a low-value controlled genuine LIVE transaction and settlement/refund test, with known charge cap, payer and accounting custodian. Do not activate public checkout before acceptance.
Owner approval/date: _______________

## D. Final release acceptance and licence
- [ ] Appoint an independent reviewer, rollback owner and release/maintenance window for the exact commit after recovery, CPU/capacity and security gates pass.
- [ ] Approve Nipe licence continuation/renewal before its recorded expiry on 18 December 2026. Never silently extend or change its plan.
- [ ] Sign off separately on paid public school onboarding and Paystack LIVE after actual merchant and restoration evidence, not just passing CI.
Owner approval/date: _______________

## Assistant-owned engineering, NOT owner tasks
Review and test PR #141 backup reliability, CPU/memory, Cron scheduling, retries, privacy escrow and cross-resource rollback; maintain PR #144's proven R2 ciphertext archive evidence; use PR #145's connected live readonly assessment and role security checks; prepare protected QA email and Paystack testing; execute approved code releases with exact-commit evidence and rollback. User has prohibited paid browser automation and separate Cloudflare accounts and prefers existing GitHub Actions credentials.

## Current objective evidence
- Real Nipe ciphertext copy: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47854034766 . 96 objects, 167510516 bytes, complete remote SHA-256 readback.
- Read-only production five-gate audit: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47863344233 . NO_GO (0/5 complete).
- Anonymous access and code regression: https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47864046187 . Live anonymous GET protected routes HTTP 401; automated regression passed.
- Latest full school backup verification_status=not_tested, offsite DB receipt null, zero independent isolated restoral runs; production Paystack secret and Resend secret absent, payments disabled, six GHS prices unapproved.
- Keep draft PRs #141, #144 and #145 and production payment/restore switch unchanged until actual acceptance.
