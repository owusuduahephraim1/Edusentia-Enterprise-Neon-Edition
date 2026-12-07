# Zoho Mail Lite: owner-selected business mailbox provider, 7 December 2026

**Selection confirmed by owner:** Zoho Mail Lite **5 GB**, two separate paid user mailboxes for the existing domain `edusentia.com`.

This is **provider selection**, not a purchased subscription, provisioned Zoho account, live mail DNS change, or successful inbound/outbound mailbox test.

## Exact selected mailbox design

| Address | Mailbox | Purpose | Required state |
|---|---|---|---|
| `info@edusentia.com` | 1 independent Zoho Mail Lite user | Enquiries, sales, quotations, onboarding | Pending paid Zoho subscription and mailbox creation |
| `support@edusentia.com` | 1 independent Zoho Mail Lite user | School support, customer incidents | Pending paid Zoho subscription and mailbox creation |

**No third mailbox** is requested. Do not create aliases pretending to be two independent mailboxes. Super Admin account requirements and exact billing are confirmed only in the Zoho checkout.

## Confirmed architecture

- Cloudflare DNS and R2 remain in the owner's EXISTING Cloudflare account. No new Cloudflare account.
- Zoho Mail Lite is the **incoming and ordinary human-to-human mail host** for the root domain `edusentia.com`.
- Retain the separately authenticated `notify.edusentia.com` transactional sender with Resend; do not route school registration notifications through staff Zoho passwords or replace the existing sending domain.
- Preserve all existing website, application, API, verifier and Cloudflare Pages DNS records. Do not replace the root apex site, www, app, verify or api records.
- No paid browser automation. Reuse already connected GitHub Actions credentials wherever their scope is sufficient.

## Owner action: purchase and establish Zoho organization (ONLY owner)

1. Visit https://www.zoho.com/mail/zohomail-pricing.html and select Mail Lite, **5 GB per user**, **2 users**. The US-facing public example lists **US$1/user/month with annual billing**, a **US$24/year planning estimate** for two seats, excluding applicable Ghana taxes and regional price/exchange differences. Confirm the **actual Ghana checkout total** in the Zoho account before payment.
2. Sign in or create the Zoho Mail organization in the legally approved Edusentia business identity. Choose the appropriate offered account region/data center and record it for data processing. Do not register a new domain.
3. Open https://mailadmin.zoho.com/ and add the already-owned **edusentia.com** in Domains.
4. For Cloudflare domain verification, prefer Zoho's documented **Cloudflare one-click / Domain Connect** path: click **Log in to my DNS**, sign into the SAME existing Cloudflare account and explicitly authorize the provider's offered domain changes if the displayed scope and zone are correct. This can avoid any new DNS API token and the currently proven Cloudflare REST DNS-read 403 limitation. If this option is unavailable, use the exact Zoho-generated TXT/CNAME verification and authorize a narrowly scoped DNS update instead.
5. Create the two independent Zoho user mailboxes in the Admin Console; set unique credentials, MFA, recovery contacts and authorized administrators.
6. Only **after both mailboxes exist**, use Zoho Admin Console > Domains > DNS Mapping / Email Configuration to inspect the account-region-specific MX, single consolidated SPF policy and DKIM selector, and an initial monitoring-only DMARC policy. Zoho can perform Cloudflare one-click authorization for eligible records, but review each proposed record before approving and do not overwrite unrelated DNS.
7. Run genuine external-to-Zoho and Zoho-to-external tests with info@ and support@, inspect authentication and record sanitized evidence; only then publish addresses on the website.

**Do NOT paste Zoho passwords, MFA codes, billing card details, domain-verification tokens or private student mail into ChatGPT, GitHub or public documentation.** A Zoho verification TXT is public after publication, but use secure provider workflows rather than sharing account credentials.

## Technical work queued and maintained in repository

- Existing detailed owner-approved runbook: `docs/ZOHO_MAIL_LITE_TWO_MAILBOX_ACTIVATION.md`.
- Non-executable DNS verification template: `ops/email/edusentia-zoho-mail-activation.template.json`.
- GitHub Actions read-only Cloudflare zone/domain check: `scripts/edusentia-mail-domain-preflight.mjs`.
- Earlier live GitHub Actions proved existing Cloudflare token **lacks DNS-record access** (HTTP 403), while R2 access works. **Do not expand this token's privileges automatically**.
- Zoho supports a provider-side Cloudflare consent flow, documented at https://www.zoho.com/mail/help/adminconsole/cloudflare.html . Account-generated MX/SPF/DKIM values are regional; never install generic copied US examples.
- Production transactional email integration still lacks a production Worker Resend secret; staging-only sender proof is not a production secret.

## Release acceptance and strict limitations

Business mail acceptance remains BLOCKED until Zoho purchase, domain verification, two independent mailboxes, domain MX/SPF/DKIM/DMARC, two-way authenticated inbox delivery, recovery ownership and MFA have been verified. User selection alone does not pass MAIL-01 or MAIL-02.
Do not deploy website contact changes or enable new paid school onboarding on this decision alone.

## Source links
- Zoho pricing: https://www.zoho.com/mail/zohomail-pricing.html
- Official Cloudflare-specific one-click instructions: https://www.zoho.com/mail/help/adminconsole/cloudflare.html
- Official email hosting: https://www.zoho.com/mail/help/adminconsole/email-hosting-setup.html
- Official DNS delivery configuration: https://www.zoho.com/mail/help/adminconsole/configure-email-delivery.html
