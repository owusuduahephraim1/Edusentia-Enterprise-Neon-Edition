# Zoho Mail Lite: final owner mailbox selection, 7 December 2026

**Latest owner decision:** Zoho Mail Lite 5 GB with exactly **one paid mailbox**, `info@edusentia.com`. This supersedes the earlier two-mailbox proposal and any earlier references to creating `support@edusentia.com`.

**Current status:** Provider and one-seat configuration approved. Subscription purchase, Zoho organization, domain verification, mailbox creation, DNS activation and actual inbox acceptance are not yet verified.

## Only selected business mailbox

| Address | Paid seats | Purpose | Activation |
|---|---:|---|---|
| `info@edusentia.com` | 1 | Business enquiries, onboarding, quotations, general administration, customer and technical support | PENDING |

**Do not create `support@edusentia.com` as a paid account, alias, forwarding address or website contact unless the owner requests it later.** No secondary mailbox is approved.

## Keep transactional email independent

Maintain the existing `notify.edusentia.com` sender with Resend for system-generated notices. Do not use Zoho login passwords for programmatic sending, replace the transactional sender, or confuse a validated staging delivery test with an activated production Resend secret.

## Owner-only activation

1. Visit https://www.zoho.com/mail/zohomail-pricing.html . Choose **Mail Lite 5 GB and exactly ONE user**; verify the actual Ghana checkout price, billing period, taxes and renewal terms before accepting payment.
2. Sign in to https://mailadmin.zoho.com/ using the company's legally approved Zoho administrator account. Add the **existing** `edusentia.com` domain. Do not purchase or transfer another domain.
3. Where offered, use Zoho's Cloudflare verification consent flow (**Log in to my DNS**) and authorize ONLY the existing Cloudflare account and the correct Edusentia zone. Otherwise obtain Zoho-generated TXT/CNAME details and configure through authorized DNS access; no guessing DNS records.
4. Create and secure exactly **one** mailbox: `info@edusentia.com`. Enable unique administrator recovery and MFA. Verify the seat and domain ownership before modifying MX.
5. Read Zoho's account-specific DNS Mapping page. Publish only its correct region-specific MX, SPF and DKIM records and a reviewed initial DMARC policy, preserving the production website, app, verifier and API DNS records. Exactly one root SPF TXT policy, and no duplicate Cloudflare Email Routing MX.
6. Test genuine incoming external email to `info@`, outgoing replies, Gmail/Outlook receipt, SPF/DKIM/DMARC alignment, sign-in MFA/recovery and a controlled mobile mail client. Record only non-sensitive evidence.
7. After real acceptance, publish `info@edusentia.com` as the **sole business/contact/support email** throughout the public site, application and customer communications via a reviewed separate production release.

**Do not paste passwords, MFA codes, Zoho administrator sessions or payment card information in chat or GitHub.**

## Important existing infrastructure boundaries

- Edusentia remains on the **same Cloudflare account** with existing R2 and Pages resources.
- Prior protected GitHub Actions using the existing Cloudflare API token returned **HTTP 403 for DNS record listing**. Do not silently expand a backup/R2 credential's DNS scope. Zoho's provider-side authorized Cloudflare connection may avoid additional tokens.
- `notify.edusentia.com` transactional sender delivery was independently confirmed in a controlled Gmail inbox with SPF and DKIM passes. That does not certify Zoho root-domain mailbox availability.
- The general older runbook `docs/ZOHO_MAIL_LITE_TWO_MAILBOX_ACTIVATION.md` is **superseded in seat count and required mailboxes**. This file is the current owner-approved configuration.

## Go-live barrier

MAIL acceptance remains **NOT COMPLETE** until the one Zoho account exists and its domain, DNS authentication, inbound/outbound email and security checks pass. The owner preference by itself is not a subscription receipt or deployment authorization.

Official Zoho information:
- Pricing: https://www.zoho.com/mail/zohomail-pricing.html
- Zoho Cloudflare domain verification: https://www.zoho.com/mail/help/adminconsole/cloudflare.html
- Email hosting: https://www.zoho.com/mail/help/adminconsole/email-hosting-setup.html
