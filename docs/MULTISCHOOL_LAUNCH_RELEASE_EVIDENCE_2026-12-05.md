# Edusentia Enterprise | Multi-school commercial launch evidence and acceptance

> **Active workstream update, December 9, 2026:** The owner has deferred **independent complete disaster recovery** and limited active launch engineering to **verified applicant onboarding** and **paid commercial onboarding**. The BKP-02 full off-site restore drill below is a *historical December 5 release requirement*, not an active task in the revised plan. See [active applicant and commercial release scope](ACTIVE_APPLICANT_COMMERCIAL_RELEASE_SCOPE_2026-12-09.md). Existing operational backups, security, student-data/privacy requirements, contracts and mandatory safeguards are **not** waived. Do not claim independent disaster recovery is complete or available. The two active release gates remain NO-GO pending genuine E2E acceptance.


**Checkpoint:** 2026-12-05 (UTC). **Status:** **NO-GO for unsupervised external paid-school onboarding**. This file is a controlled operator record, not a certificate of legal compliance, merchant activation, completed disaster recovery or commercial customer consent.

## Verified production state

- **Production API/Cloudflare Pages**: Worker and custom-domain application are published; the Licence Renewal Management Centre rendered in the owner's real MFA/AAL2 session; renewal anonymous request returns HTTP 401. Custom-domain UI asset SHA parity has passed.
- **Neon production master**: project `calm-grass-25059501`, branch `main`, database `edusentia`. One isolated operational tenant, **Nipe International School**, Professional/Term 1, licence active until **2026-12-18 23:59:59.999 UTC**. One active school registration, no other active schools, zero applicant accounts, zero billing orders/events, zero enabled billing prices and zero running or failed provisioning jobs.
- **Restricted renewal access**: deployed and visually accepted. No production renewal proposals or authorization codes were created through launch verification. Keep this function separate from initial paid school enrolment.
- **Release flags**: production source has `BILLING_CHECKOUT_ENABLED=false`, `SCHOOL_ACCESS_GATE_ENABLED=false`, `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`. The owner's screenshot confirms `PAYSTACK_PROD_CODE_RELEASE_APPROVED=false`.
- **Reference parity**: preserve and consult the Supabase implementation for defects and workflow differences. Neon production is the source of truth for live school records; the two editions are not interchangeable.
- **Latest scheduled public readiness run**: 2026-12-05 16:26 UTC, all six monitored public HTTPS endpoints PASS. **MX, SPF and DMARC PENDING**. The single production tenant's latest successfully verified full backup was **older than the provisional 48-hour alert threshold**. A later production release verified a qualifying backup for its protected release window, but a full independent off-site copy and complete restore drill have not thereby been established.
- **Synthetic QA**: separate Neon project `damp-bird-25634962`, branch `qa-main` (`br-cool-sun-be6i7z3v`), master database `edusentia` with synthetic billing school `QA_EDUSENTIA_BILLING`. Never treat a Neon branch cloned from production as synthetic QA.

## Release gates, with distinct owners and evidence

| ID | Gate | Current decision | Evidence required before PASS |
|---|---|---|---|
| SEC-01 | Paid-access fail-closed restrictions and MFA | **BLOCK** | QA proves unverified, unpaid, expired, suspended and unapproved schools cannot read/write any business or R2/backup route; authorized school admin can activate after verified payment and MFA. Existing Nipe remains unaffected. |
| AUTH-01 | School applicant verified registration, password and account transfer | **BLOCK** | Secure transactional sender verified, single-use email link delivered, 30-minute token expiry tested, replays rejected, 12+ character password enforced, login restrictions, rate limiting, MFA on school admin; browser and API acceptance on Basic/JHS and SHS. |
| MAIL-01 | Domain email and support | **BLOCK** | Owner creates two real independent **Zoho** mailboxes (or approves other provider) with tested MX, SPF, DKIM, DMARC, incoming/outgoing delivery and mailbox MFA; do not advertise untested aliases. |
| MAIL-02 | Applicant transactional email | **BLOCK** | Separate **Resend** account/sender domain or another reviewed provider, protected `RESEND_API_KEY` and `EMAIL_FROM`, live sender verification, HTTPS/TLS, delivery, bounces and recovery policy. Confirm applicant setup URL points to correct production `app.edusentia.com` host; current Worker `APP_ORIGIN` defaults to GitHub Pages and MUST be verified/corrected before enabling applicant login. Never expose verification tokens publicly. |
| PAY-01 | **Paystack Live** merchant and signed webhook | **BLOCK** | Owner confirms regulated business identity, approved active merchant, settlement bank, webhook mode, restricted live secrets, successful provider-generated test, real signed webhook verification, duplicate/retry protection, operational reconciliation, refunds, tax/receipt responsibility and approved incident escalation. Previous synthetic TEST evidence does **not** authorize live collection. |
| FIN-01 | Paid plan pricing and commercial terms | **BLOCK** | Authorized GHS Starter/Professional/Enterprise term/year rate card, capacity caps, invoice/tax policy, refunds, renewal/grace and exceptional access documented and signed. All six current configured prices are **disabled**. |
| BKP-01 | Verified fresh encrypted master and per-tenant backups | **BLOCK** | Current full verified export with DB+R2 manifest/checksums, safeguarded keys and retention evidence. Do not infer this from a Neon snapshot alone. |
| BKP-02 | Independent off-site copy and restore | **BLOCK** | Off-platform encrypted backup copy, independently tested restoration to isolated Neon/R2 environment, validated counts and protected objects, documented observed recovery point/time, named custodian. |
| LEGAL-01 | Ghana Data Protection Commission and data processing agreements | **BLOCK** | Ghana legal/privacy specialist confirms applicable controller/processor registration status under Act 843 and records DPC evidence, executed school SaaS contract and data-processing addendum, child/student privacy and international transfer safeguards. |
| OPS-01 | School onboarding and supervised acceptance | **BLOCK** | Named operational and support owners, school signatory, role training, MFA recovery, SMS/email support, domain ownership and runbook. Accepted synthetic Basic/JHS and SHS isolated schools first, then the approved first real-school pilot. |
| LIVE-01 | Final production commercial release | **BLOCK** | Recorded release change approval, reviewed PR, production backup/restore evidence, signed gate checklist, authorized prices, provider evidence, rollback owner, staged rehearsal, independent deployment observation and owner go/no-go decision. |

**No new real-school data** should be imported and no real-school records should be provisioned merely to clear a synthetic test. The existing production onboarding validation workflow has been converted to **read-only** and can no longer invoke its historical mutating script. The historical script now rejects any run not explicitly confirmed for the separate synthetic QA Neon host and staging Worker.

## Exact customer journey to accept in staging

1. Applicant opens the public school registration form and submits institution identity, authorized contact and approved captcha. The server issues **no usable administrator credential** before email verification.
2. Applicant receives a single-use transactional verification link, completes password setup, confirms school application status and cannot call tenant APIs.
3. Platform Super Administrator verifies school identity, institution type, plan/capacity, legal terms and contact; either rejects or approves with AAL2.
4. Protected provisioner creates a unique, isolated Neon database from the certified template, assigns the applicant's verified email, preserves its authenticated password hash once and requires administrator MFA on first school login.
5. Before successful provider payment and approved licence redemption, the new school is **restricted** to the approved activation/catalogue endpoints. Starter default must **not** silently grant full access.
6. Paid checkout uses an authorized amount, GHS, unique order reference, signed webhook, server-side provider re-verification and approved authorized code. School System Administrator redeems the correct one-time code with MFA.
7. Validate full school operations for its contracted modules: calendar, teachers, classes, subjects, SBA/exams, reports, certificates, transcript, finance, R2, backup, restore access, expiry and role boundaries. Capture independent school owner acceptance.
8. Save full per-school backup, complete security handoff, test recovery contacts, get go-live signature and open operations to that school alone. Monitor first transactions and support tickets before wider enrollment.

## Required owner-managed external services

- **Zoho Mail or chosen business mailbox provider**: authorized organization account and mailbox users, provider-specific MX/SPF/DKIM/DMARC values, real inbound/outbound tests. Prepared runbook: `docs/ZOHO_MAIL_LITE_TWO_MAILBOX_ACTIVATION.md`.
- **Resend or approved transactional provider**: verify actual sender domain and public DNS, install account-owned secret using a secret manager, send a controlled link to an authorized QA mailbox, never place credentials in GitHub source or chat.
- **Paystack**: owner must complete Ghana business activation and settlement details; configure and approve live secret/production merchant controls only after commercial owner approval. Official guidance: https://support.paystack.com/en/articles/2125506 and https://support.paystack.com/en/articles/2123842.
- **Legal**: obtain Ghana-qualified counsel review and actual DPC status evidence; official registration: https://app.dataprotection.org.gh/. See Data Protection Act 2012 (Act 843) and `docs/SCHOOL_ONBOARDING_AND_SUPPORT_PLAYBOOK.md`.
- **Recovery**: named backup custodian and separate off-site storage ownership, documented restore drill, non-destructive verification. Do not delete or modify Nipe's database/R2 to simulate another school.

## Release/rollback rules

- Do not turn on Paystack or school access flags because code was merged, a public endpoint is healthy, or a synthetic test passed.
- Do not paste `sk_live_` keys, verification email tokens, MFA recovery codes or student data in chat, job output or PR comments.
- A PR with code changes needs exact-commit SQL, Worker, tenant, frontend and staging acceptance. An owner-approved worker publication is separate from Paystack merchant collection authorization.
- During first external onboarding, preserve Nipe's Professional licence and records, and prove new tenant isolation with negative cross-school access tests.
- The original Supabase repository and reference compatibility matrix must be consulted when diagnosing features or discrepancies, but Supabase production data must never be copied into Neon QA.
- Any failed gate remains **NO-GO**, not "conditionally passed" on assumed evidence. Owner must sign gate closure, choose rollout window, name incident contact and authorize billing separately.

## Owner acceptance log (not executed)

| Approval role | Actual name/authority | Signature/date | Result/evidence |
|---|---|---|---|
| Edusentia product owner | To appoint | Not signed | Pending |
| Information security / recovery owner | To appoint | Not signed | Pending |
| Commercial finance / Paystack merchant owner | To appoint | Not signed | Pending |
| Privacy and Ghana DPC legal reviewer | To appoint | Not signed | Pending |
| First external school authorized signatory | To appoint | Not signed | Pending |

**Decision as at 2026-12-05:** technical licensing functionality is live; unsupervised paid-school onboarding is **NO-GO** until the outstanding services, agreements, security and recovery evidence above are satisfied.
