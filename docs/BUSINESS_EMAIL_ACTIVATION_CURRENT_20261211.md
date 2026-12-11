# Edusentia business email activation, current release gate

**Address:** \`info@edusentia.com\` (not \`info.edusentia.com\`).
**Owner:** Nana K IT Solutions Consult.
**Current state (11 December 2026):** Owner explicitly confirms the existing Zoho business mailbox `info@edusentia.com` is provisioned and enabled. This is owner-attested, not independently authenticated by the connected tool. A live DNS audit confirms Zoho MX, one SPF, and DMARC. Physical inbound/outbound sending and DKIM alignment remain not independently verified. The selected Zoho setup was documented in \`docs/ZOHO_MAIL_LITE_TWO_MAILBOX_ACTIVATION.md\`. Existing Gmail source searches did not demonstrate receiving at this address. This status is not proof a mailbox does or does not exist.

## Read-only DNS check
GitHub Actions workflow \`Edusentia Business Email DNS Audit (READ ONLY)\` reports MX, number of SPF policies, and DMARC presence for \`edusentia.com\`. It has no secrets and cannot change DNS. A healthy DNS report **does not** mean mail is operational.

## Required provider-owned setup
1. In Zoho Mail Admin, confirm the organization is paid/active, the exact account region, ownership verification for \`edusentia.com\`, and an independent \`info@edusentia.com\` user with MFA. If an account exists, do not purchase a duplicate.
2. Copy the **actual Zoho provider-generated** verification, MX, SPF, DKIM and DMARC settings from that domain's configuration screen. Do not use guessed, generic or cross-region records.
3. In Cloudflare DNS, add only those exact mail records. Retain all website and production API CNAME, worker and TXT records. Only one root SPF policy. Do not mix Cloudflare Email Routing MX with Zoho receiving MX.
4. Confirm the provider shows DNS verified; send actual external Gmail and Outlook **inbound** messages to info@, check receipt in Zoho, and send **outbound** replies to both, verifying aligned SPF/DKIM/DMARC. Check junk mail and failed/bounced deliveries. Keep private messages, account passwords and verification tokens out of GitHub.
5. Only once the actual sender/receiver and owner credentials are verified, replace the website's "Business email setup is in progress" text with \`mailto:info@edusentia.com\` links and run the protected \`Edusentia Public Website\` release. Optional second independent support@ mailbox must be separately verified; do not imply it is active by default.

**Blocked owner/provider step:** grant access to the existing Zoho business account, or create/activate its selected Mail Lite mailbox; the assistant cannot verify or purchase a private mailbox with GitHub access alone. The Cloudflare connected browser automation is unavailable while its service wallet has insufficient funds. The repository and public website remain functional without changes to mail DNS.

## Acceptance evidence
- Provider admin: domain and mailbox active, MFA configured.
- Public DNS: MX, SPF uniqueness, DKIM selector, DMARC monitor policy verified.
- Inbox: exact externally sent test received and external reply delivered.
- Website: address only published after mail is operational, never with unsupported claims.

## Owner-confirmed mailbox and website publication, 11 December 2026

The owner clarified that `info@edusentia.com` already exists and is enabled. Do not buy a duplicate mailbox or modify existing Zoho MX, SPF or DMARC. The website's footer (home, privacy, security), enquiries call-to-action, FAQ, and automated website guide now use the owner-authorized `mailto:` contact. Independent send/receive tests and DKIM alignment are still pending verification, so this change does not certify email deliverability. Publication does not require storing account credentials in the repository.
