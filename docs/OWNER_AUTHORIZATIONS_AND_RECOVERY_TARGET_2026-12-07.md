# Owner-authorized recovery and commercial release scope, 7 December 2026

**Owner statement:** Explicitly authorizes a temporary, private isolated restore of Nipe's encrypted full backup using its existing protected encryption key, preserving production and never disclosing the key. Also authorizes business email aliases, necessary domain verification, notify.edusentia.com transactional sending and one real controlled inbox test; authorized merchant onboarding, six Ghana-cedi plan prices, one controlled real-money merchant test, and final protected release after technical checks pass. Owner references Nipe Professional licence renewal before 18 Dec 2026.

**Authorization is NOT a claim that missing provider details, merchant KYC, approved amounts, recipient address, custodian identity or final technical acceptance were supplied.**

## 1. Authorized recovery target actually provisioned

| Property | Value |
|---|---|
| Neon project | existing isolated QA project damp-bird-25634962 |
| Branch | recovery/nipe-owner-authorized-cleanroom-20261207 |
| Branch ID | br-withered-mode-bezu6i5q |
| Parent | synthetic QA branch br-cool-sun-be6i7z3v, NOT production Neon |
| Protected | true |
| Target database | edusentia_nipe_disaster_recovery_20261207 |
| DB owner | edusentia_owner |
| Fresh database verification | 0 non-system application tables, 0 optional extensions |
| Production branch | br-billowing-sun-b5jctvmk, UNCHANGED |
| Source encrypted archive | Nipe 2026-12-06, backup ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96 |
| Source and recovery ciphertext | 96 objects and 167510516 bytes, full SHA-256 readback previously PASSED |
| Archive decrypted/imported | NO, still not restored |

The branch was deliberately created in the existing **QA** Neon project rather than branching production and calling a clone a restore. The target has no live student records until an authorized authenticated import takes place. Do not deploy plaintext backup files into GitHub, chat, logs, untrusted provider workspaces or public R2 buckets.

**Key limitation:** The actual production BACKUP_ENCRYPTION_KEY exists only as a protected Cloudflare Worker secret binding, not an exportable GitHub secret. The current production restore engine is deliberately hard-disabled by CERTIFIED_ISOLATED_RESTORE_ENGINE=false. We must design/test a narrowly scoped protected on-Worker decrypt/import path to the fresh QA database with real privacy/audit escrow and robust R2 rollback. Do not extract/recreate the key, disable the production fail-closed guard, or substitute a Neon clone for real restore evidence. No live restore has yet been attempted.

## 2. Pricing candidates from actual production master (ALL DISABLED)

| Plan | Academic term (GH₵) | Academic year (GH₵) |
|---|---:|---:|
| Starter | 299.00 | 799.00 |
| Professional | 699.00 | 1,899.00 |
| Enterprise | 1,499.00 | 3,999.00 |

These are pre-existing values read from platform.billing_prices on 7 Dec 2026; they were not invented or enabled. **A general approval of six prices does not identify these exact figures or their legally approved effective date.** Keep enabled=false until the owner specifically ratifies the amounts as shown, merchant KYC/settlement is independently confirmed, tax/refund policies reviewed, and protected signed-live-webhook/settlement verification passes. A test Paystack transaction cannot be initiated without actual Paystack LIVE merchant credentials and a specified payer/capped amount.

## 3. Business email ownership scope

Owner authorized business email, notify.edusentia.com as transactional sender, domain verification where necessary, and one controlled genuine delivery test. The owner's **latest selection on 7 December 2026** is **Zoho Mail Lite 5 GB, exactly one paid account: info@edusentia.com**. The prior two-mailbox plan is superseded. Do not create support@edusentia.com as a separate account or alias without subsequent authorization. Subscription purchase, Zoho account/region, mailbox administrator identities, exact DNS mapping and forwarding or recovery recipients are not yet configured or verified. Production Cloudflare Worker had no RESEND_API_KEY binding when audited. Previous staging docs reported verified notify.edusentia.com sender and staging-only secret; this is not a production token and it cannot be extracted.

Never overwrite unrelated Cloudflare DNS records or configure SPF/DKIM with guessed DNS values. Provider dashboard-generated values and an owner-controlled recipient address are required for real end-to-end acceptance.

## 4. Final release guard

User condition: release is approved **only after** technical checks pass. It is **not** authorization to merge the draft backup engine or release uncertified code immediately. Preserve merchant mode disabled and existing school licences unless an exact policy/renewal is approved and audited. Designated named release approver, maintenance time and rollback custodian are still unknown; no identity was invented.

## Technical work ownership

Carry out in existing GitHub, Neon and same-account Cloudflare only, reusing protected credentials; no paid browser automation or second Cloudflare account. Continue offline QA and authorized isolated staging code while refusing full production GO until independent Nipe restore, real full-size Worker CPU/queue acceptance, privacy/audit chain, email inbox, live merchant bank settlement and owner-reviewed exact-commit release evidence pass.


## 5. Live DNS permission and public-domain audit (18:44 UTC)
GitHub Actions run [#47894078467](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47894078467) used the existing protected Cloudflare token, with NO DNS writes.
- Cloudflare zone enumeration for edusentia.com succeeded, but zone DNS-record listing returned HTTP 403 for the existing token. Never silently broaden its permissions.
- Independent public DNS resolution from the GitHub runner found **no root edusentia.com MX, SPF, or DMARC** responses. This is an observed lookup result, not a verified ability to change the zone.
- No domain verification record was created, no mailbox activated, no transactional email sent.
- A separately scoped Cloudflare DNS permission grant or owner-level provider update will be necessary for DNS edits. This is an exception to reusing existing credentials **only when** the existing Cloudflare token definitively lacks that scope.
- Full code regression, live API health and production anonymous access-denial checks passed in the same run. Overall five release gates remain NO-GO.


## 6. Later owner selection: Zoho Mail Lite, 7 December 2026
The owner ultimately selected **Zoho Mail Lite 5 GB for one mailbox only: info@edusentia.com**. The earlier two-mailbox request is superseded. Exact configuration blueprint and owner actions: `docs/ZOHO_MAIL_LITE_OWNER_SELECTION_2026-12-07.md`. The user's one-mailbox selection is NOT a payment confirmation or live mailbox verification. Official Zoho provides a Cloudflare owner-consent/one-click domain connection path, avoiding a separate Cloudflare account or broadening existing R2 credentials.


## 7. Business mailbox owner-attested activation and evidence (7 December 2026, 21:58 UTC)

**This update supersedes the earlier pending Zoho purchase/DNS/inbox facts in sections 3, 5 and 6 above.** The owner provided screenshots of genuine Zoho and Gmail UIs. Those screenshots support the following, but they are not a substitute for a separately inspected RFC 5322 email authentication header or provider API response:

- Zoho Mail Lite subscription paid, one-year term; Zoho Admin Console shows one licence, one active user and one paid business mailbox, `info@edusentia.com`, with renewal 7 December 2027.
- Zoho domain ownership for `edusentia.com` verified. Owner used one-time Cloudflare authorization in SAME existing Cloudflare account, without granting broader access to the existing R2-only GitHub token.
- Zoho Domain Configuration separately showed all three MX hosts verified (`mx.zoho.com` priority 10, `mx2.zoho.com` 20, `mx3.zoho.com` 50), root SPF `v=spf1 include:zohomail.com ~all` verified, DKIM `zmail._domainkey` verified/enabled.
- Zoho Domain Configuration showed DMARC `_dmarc` verified with `v=DMARC1; p=none; sp=none; adkim=r; aspf=r; pct=100`. This is a monitoring-only policy and does not reject unauthenticated messages.
- Real **Gmail → Zoho** incoming mail received in the Zoho inbox, subject `Edusentia Mail Delivery Test`.
- Real **Zoho → Gmail** outgoing message displayed in Zoho Sent and the recipient's Gmail Inbox, subject `TEATING`, sent from `info@edusentia.com`.
- The Zoho inbox displayed a Zoho Accounts notification stating authenticator-app MFA successfully enabled, mode `OTP Authenticator`.

**Technical boundary:** The connected Gmail connector does not authorize access to the screenshot recipient's account, so I did not independently inspect Gmail `Authentication-Results` headers for the outgoing test. Therefore state Zoho DNS validation and bidirectional user-attested delivery **PASSED**, but exact Gmail SPF/DKIM/DMARC message-header alignment **not yet independently inspected**. Do not mischaracterize this omission as delivery failure.

**Separate production application requirement remains:** Cloudflare Worker production `RESEND_API_KEY` binding was previously absent; this is for transactional `notify.edusentia.com` email and is **NOT** supplied by Zoho Mail Lite. Never claim that a working business inbox proves production-generated applicant mail is enabled.

**No public website/contact records or production Cloudflare Worker settings were modified by these screenshots or this documentation update.**
