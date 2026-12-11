# Edusentia Enterprise | Active release scope: Applicant onboarding + Commercial onboarding

**Owner instruction:** December 9, 2026. This is the current release workstream scope, superseding the *priority and launch gate sequencing* in earlier multi-school readiness trackers. It does not erase their historical evidence or relax unrelated security, privacy, contract or financial obligations.

## December 11, 2026 accepted milestone

**Applicant identity subgate PASSED in isolated synthetic staging.** Actual controlled email #21, protected staging Worker login patch #2 and final independently read-only session confirmation #8 all passed. The final audit returned `VERIFIED_SIGNED_IN` with a consumed verification token and zero tenant provisioning; see [final QA identity acceptance](APPLICANT_QA_IDENTITY_FINAL_ACCEPTANCE_20261211.md).

**Gate A remains OPEN** for separate synthetic Basic/JHS and SHS Super Administrator review, denial, provisioning, one-time school-admin credential handoff and mandatory MFA. **Gate B remains NO-GO** for public checkout pending commercial, Paystack signed webhook and paid-access acceptance. No production flags were changed by this documentation checkpoint. Historical December 9 evidence below is preserved as dated information.

## Active launch workstreams

### A. Applicant email delivery and school onboarding

1. Protect the verified Resend sender bindings and correct HTTPS canonical applicant setup link.
2. Deliver an actual single-use verification link to a **previously authorized, controlled QA inbox** through an isolated staging Worker connected only to the independent synthetic QA Neon project.
3. Accept verified ownership, enforce 30-minute token expiry, one-use redemption and replay refusal, bounded resend/cooldown, password policy, secure applicant-only sessions and logout. Do not reveal tokens to logs or GitHub output.
4. Exercise pending, denied and approved registration status and enforce zero tenant/API access for unapproved applicants.
5. Test both Basic/JHS and SHS school types, verified Super Admin AAL2 decision, isolated school provisioning and one-time credential transfer to the school administrator with mandatory MFA.
6. Prove Nipe International School's live database, files, staff/student records, permissions and licence remain untouched.

**Evidence on December 9:** Production Cloudflare serving Worker audit passed in Actions run 48298327492 with the protected `RESEND_API_KEY` / `EMAIL_FROM` pair. A prior transactional sender QA email reached the controlled business inbox, but it was a provider-only email, **not** a complete applicant verification flow. Zero applicant accounts in isolated QA at last read. Draft PR #162's synthetic lifecycle and retry tests passed Worker CI. **Gate A: NO-GO** until genuine staging provider delivery, token redemption, approval and tenant separation are demonstrated.

### B. Full commercial school onboarding

1. Approve and publish actual Starter/Professional/Enterprise term/year GHS prices, tax/receipt, refund, renewals/grace, capacity and customer contract terms. Current six subscription prices are disabled.
2. Maintain Paystack TEST and LIVE environment separation, protected secrets, owner authorization and a real merchant-approved settlement destination.
3. In synthetic QA, verify hosted checkout, exact plan/period/tenant/amount/currency, signed provider webhook, provider GET re-verification, duplicate/retry idempotency, pending/failed/refunded state and no cross-tenant access.
4. Reconcile the four historic `checkout_initialization_uncertain` TEST orders using their existing original references; do **not** fabricate paid events, retry ambiguous charges or treat the standalone GHS 2 merchant pilot as an Edusentia order.
5. Prove Super Admin MFA approval and one-time code issuance, school-admin MFA redemption, paid-only full access, expiry/suspension restrictions and legitimate renewal without affecting Nipe's current licence.
6. Confirm verified owner approval of the production code rollout, operational contacts, customer legal terms, incident response and payment controls before enabling LIVE collection. Public billing must remain disabled until this evidence exists.

**Evidence on December 9:** The owner's one real GHS 2 Paystack Live merchant Payment Page charge succeeded; the account page was independently read as **Inactive**. This is **merchant acceptance only**, not Edusentia checkout/webhook acceptance. One older paid/activated synthetic TEST QA order and four uncertain TEST orders remain in the isolated ledger. Draft PR #161's Paystack mode-matching unit checks passed. Production still has zero Edusentia billing orders/events. **Gate B: NO-GO** for unrestricted commercial onboarding.

## Deferred workstream: Independent complete disaster recovery

**Owner-deferred, not an active Release A or Release B acceptance gate.** Do not request new recovery credentials, rerun recovery preflights, perform full DB + R2 copies or restorations, finish or merge the Draft recovery executor PR #159, introduce new school-visible restore functions, or represent the feature as available **until renewed owner authorization**.

Preserve all existing operational backup jobs, retention, snapshots, data security controls, private storage settings, current school records and historical recovery evidence. Do not delete backups, disable existing safeguards, or roll back production protection because the new recovery project is deferred. The deferral leaves **independently proven off-platform, full database + file restoration currently unavailable**; this remains a documented continuity/data-loss exposure and is **not** certified by a passing snapshot check.

Any legally or contractually mandatory backup, retention, breach-response or student-data safeguard remains a hard prerequisite. Before admitting external schools or their children’s data, the owner and qualified privacy/security reviewers must decide whether the actual existing protection baseline meets those obligations; deferring the enhancement does not waive applicable law or signed school contracts. If mandatory controls are inadequate, commercial go-live remains NO-GO regardless of the two active technical workstreams.

## Gates that are not waived

- **SEC:** fail-closed registration and paid-only access, role and MFA controls, tenant isolation, signed file URLs, no Nipe regression.
- **LEGAL:** Ghana privacy/data-processing compliance, DPC status as applicable, school agreements, child-data consent and international transfers.
- **MAIL:** authorized sender, verified deliverability, bounce/retry handling and real inbox access.
- **FIN/OPS:** approved prices, settlements, refunds, taxes/receipts, support, school signatory, release/rollback procedures and real owner approvals.
- **LIVE:** gated rollout to one approved school only after the relevant checks pass, with no automatic activation merely because PRs merge or the GHS 2 pilot succeeded.

## Owner/engineer handoff

| Priority | Next action | Ownership | Status |
|---|---|---|---|
| 1 | Inspect QA-only staging Resend/Turnstile/APP_ORIGIN readiness, then run one controlled real applicant delivery/redemption | Engineering; owner for provider-side secrets or verification | Open |
| 2 | Complete Basic/JHS and SHS applicant provisioning, handoff/MFA and denied/expired paths against synthetic QA | Engineering | Open |
| 3 | Review four uncertain TEST checkout orders read-only and rerun signed webhook + idempotency + activation QA without LIVE charge | Engineering, with protected TEST account | Open |
| 4 | Authorize commercial price card, terms, taxes/refunds and staged rollout | Owner and qualified legal/finance reviewers | Open |
| Deferred | Complete off-site disaster recovery executor and real restore drill | Only after renewed owner approval | Paused |

**Release decision today:** Gate A = **NO-GO**, Gate B = **NO-GO**, and the independent complete disaster recovery project = **DEFERRED**, not a third active GO/NO-GO ticket. Preserve existing backups and all remaining safety gates.
