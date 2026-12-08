# Edusentia production: five-gate live read-only decision, 7 December 2026

## Decision: NO-GO, 0 / 5 complete end-to-end gates

**Evidence run:** https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47863639837
**Evidence ZIP:** https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47863639837/artifacts/16077984109
**Prepared in:** draft PR #145. Existing independently protected branches PR #141 (staged backup verification) and #144 (ciphertext R2 copy) remain unmerged.
**Scope:** owner-authorized read-only live checks against the production main Neon database, Nipe tenant metadata, Cloudflare Worker settings and existing same-account R2 buckets. No SQL mutation, object PUT/DELETE, payment, email send, Worker deployment or secrets disclosure.

### Measured facts
- Production Worker HTTPS /api/health **200**, database=true, storage=true.
- Current Nipe full encrypted archive ID ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96, completed 2026-12-06 16:15:45 UTC; source **96 encrypted objects**, 167,510,516 bytes; same-account recovery **96 matching objects**, identical total bytes. Prior complete per-object SHA-256 ciphertext readback confirmed in run #47854034766.
- That specific backup still has verification_status=not_tested, verification_checked_at=NULL, offsite_copied_at=NULL, **zero** passed full recovery tests and **one** unfinished recovery test. Do not mark it restored or account-independent based on the R2 copy.
- Nipe operational licence currently active, expiry 2026-12-18T23:59:59.999Z; owner should address renewal before expiry.
- Deployed Cloudflare Worker secret binding names: all **six** audited essential bindings present, including BACKUP_ENCRYPTION_KEY and BACKUP_SIGNING_SECRET. Secret VALUES were never read.
- Deployed production RESEND_API_KEY binding **absent**, PAYSTACK_SECRET_KEY binding **absent**. Production Worker PAYSTACK_MODE=disabled, BILLING_CHECKOUT_ENABLED=false, PAYSTACK_LIVE_APPROVED=false, SCHOOL_APPLICANT_LOGIN_ENABLED=false.
- Public DNS resolver from GitHub Actions found no MX/SPF/DMARC for root edusentia.com; independent authoritative DNS cross-check and actual provider-mailbox delivery are still needed. No production DKIM, controlled inbox delivery or separate business-mailbox activation was certified. The Resend QA sender notify.edusentia.com was previously shown verified in staging documentation, not equivalent to a configured production email secret.
- Neon master: **0** billing orders, **0** billing events, **0** enabled GHS plan prices. No live Paystack merchant ownership, settlement, refund or signed live webhook acceptance evidence. Do not invent approval or collect money.
- Repository full nonproduction regression: **846 tests**, **843 passed**, **zero failures**, **three TODO**; npm run check passed. The 3 TODOs do not certify live student identity, Worker load, a real merchant or provider inbox.

### Supplementary live anonymous-access security proof (partial PASS)

**Run:** https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47864046187
- GET /api/session with no credentials returned authenticated:false, with no user, session or membership.
- GET /api/platform/license-renewals returned HTTP 401.
- GET /api/platform/tenants returned HTTP 401.
- GET /api/compat/functions/scheduled-backup returned HTTP 401.
- Three additional guest-denial contract tests passed. No authentication secrets, student data, production SQL or R2 mutations were sent.
- Full nonproduction regression and Worker source quality check also passed in the same CI run.
- This is **only** guest access denial. It cannot certify real role-specific MFA, cross-school access or tenant provisioning, which remain BLOCKED.

### Required work to close each gate
1. **Recovery:** create a new confidential, isolated, authorized Neon recovery DB and private recovery R2 namespace. Import/authenticate/decrypt the **same** sealed Nipe backup with existing production-controlled key through a privileged audit route that does NOT expose encryption key or student data to public logs/artifacts. Prove source SHA, counts, 93 original object checksums, 10 protected privacy/audit tables, identity reconciliation, ownership and measured RPO/RTO. Preserve production fail-closed restore. Use only controlled clean room/privileged test; a Neon branch clone by itself is not encrypted archive recovery.
2. **Backup engine:** independent code review then finish draft #141 in staging: real full-size Worker CPU/memory, durable verification/retry, 2-minute/two-stage scheduler actual runtime, interrupted job recovery, 10-school 72-hour target, versioned storage namespace and authorized CAS cutover/rollback. Do not merge/deploy based on synthetic tests.
3. **Security/email:** actual full tenant isolation and permission acceptance under role-specific MFA accounts. Configure owner-controlled company mailbox provider and verified MX/SPF/DKIM/DMARC. Activate audited protected production transactional sender secrets only after domain ownership/provider approval; prove a real controlled-inbox one-time applicant link redemption, replay rejection, login and full provisioning. Do not expose students or send unsolicited email.
4. **Paystack Live:** separately validate legal merchant ownership, Ghana settlement bank and Paystack live activation; owner approves six GHS price periods and legal/tax/refund terms. Install live key privately under protected Worker secret management, select approved HMAC webhook mode, verify controlled real payment/settlement/refund and licence activation. No fake transactions or force-flipping flags. Public checkout remains DISABLED.
5. **Protected release:** independent reviewer signs exact combined commit and rollback owner, apply reviewed migrations in correct DB roles, perform planned backend-first Worker/Pages deployment, re-check prod service health, role workflows, business email, merchant and R2 recovery; rollback on any failed gate. GO only when all above proofs exist.

### External account/approval dependencies
Connected tools can verify the existing GitHub, Neon and Cloudflare resources, but no connected Paystack merchant-management, Resend sender-management, or Zoho mail setup action was found. Production lacks both provider secret bindings, so these cannot be created out of the existing Cloudflare token. User credentials, real bank/merchant ownership and commercial price approvals must not be guessed. No paid browser-automation service or additional Cloudflare account is required or permitted for this project.

### Security and governance
No production configuration switches, school account roles, retention locks, payment states or database rows were changed by this audit. Same-account R2 recovery protects only against a subset of bucket failures and is not account-independent. The repository is **not** certified for unrestricted real-school paid onboarding on this evidence.

## Updated email verification, 7 December 2026, 22:06 UTC

**Live CI evidence:** [run #47930076918](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47930076918). Additional independent checks and regression suite are in draft PR #145.

- **Business email, PASS:** Owner-completed Zoho Mail Lite 5 GB with **one mailbox only**, `info@edusentia.com`. Screenshot evidence demonstrated active annual subscription, domain ownership, single Zoho account, three verified MX records, SPF, DKIM, DMARC (monitoring `p=none`), Gmail-to-Zoho inbox receipt, Zoho-to-Gmail inbox receipt and authenticator-app MFA.
- **Independent public DNS, PASS:** Node-based CI resolved expected MX priorities 10/20/50 with no unexpected MX, exactly one SPF `v=spf1 include:zohomail.com ~all`, the `zmail._domainkey` DKIM key and monitoring DMARC `_dmarc`. Test fixtures cover duplicate SPF, conflicting MX, absent DKIM and unsafe DMARC changes. No Cloudflare secret or DNS write was needed.
- **Automated application email, BLOCKED:** Cloudflare Worker settings read-only inspection: staging Worker `edusentia-enterprise-neon-api-staging` has a `RESEND_API_KEY` encrypted secret but **no matching `EMAIL_FROM` binding**; production Worker `edusentia-enterprise-neon-api` has **neither `RESEND_API_KEY` nor `EMAIL_FROM`**. The existing GitHub Actions `RESEND_API_KEY` secret is **absent**. No secret was viewed, exported, created, emailed, or printed.
- **Security limitation:** Stored Cloudflare Worker `secret_text` values are not extractable through a read-only binding listing. Do not attempt to move the staging secret by scraping or logging its contents. Reuse a working credential from the existing Resend account only if accessible within its secure owner interface; otherwise request one minimal-scope Resend sending key for the same account, then add it to the authorized production Worker settings without posting it in chat or GitHub.
- **Next engineering gates:** Set reviewed sender name `Edusentia <no-reply@notify.edusentia.com>` in staging and production with a protected config rollout; test with a synthetic controlled recipient after key installation. Preserve applicant login, public onboarding and Paystack Live disabled until their own gates pass.
- **Commercial release remains NO-GO:** A working Zoho business inbox alone does not establish production applicant email, real archive restore, verified merchant payment or approved protected deployment.



## Owner Resend dashboard evidence, 7 December 2026, 22:15 UTC

Two owner-supplied screenshots from the **existing** Resend account confirm:
- Resend **Emails → Sending** lists two provider messages, each with subject `Edusentia transactional sender QA`, each marked **Delivered**. One destination is an owner-controlled Gmail account and the other is Resend's `delivered@resend.dev` QA address.
- Resend **API keys** lists exactly **one** existing key named `Edusentia-Staging-Email`, with **Sending access** (not full access) and last-used approximately one day earlier. The UI displays only a **masked token**; no reusable plaintext token is present in the screenshot.
- This updates the prior provider-only acceptance from UNVERIFIED to **owner-evidenced provider delivery PASS**, but **does not** prove that the production Cloudflare Worker holds the key or that its applicant verification flow sends successfully.
- Independently verified Worker inventory on 7 December still shows staging `RESEND_API_KEY` present but `EMAIL_FROM` absent, production `RESEND_API_KEY` and `EMAIL_FROM` both absent, and repository GitHub Actions `RESEND_API_KEY` absent. Retain that fail-closed evidence.
- Avoid deleting or rotating the existing staging key until an authorized replacement has passed staged and live sender tests. If its plaintext key has been securely saved, use it only within the approved scope. Otherwise create a **distinct domain-scoped sending-only production key in the same Resend account**, and install it in a **protected GitHub Actions environment** or protected production Worker secret through the account owner's secure UI. Never expose key values in chat, PR comments or logs.
- Do not create another Resend, Cloudflare or Zoho account, enable Paystack Live, or authorize public applicant onboarding simply because provider emails were delivered.

## Protected production Resend Actions secret gate passed, 7 December 2026, 22:42 UTC

Owner configured and saved required-reviewer protections on GitHub environment `edusentia-worker-production` with reviewer `owusuduahephraim1`, no administrator bypass and only `main` deployment branch. The protected **read-only** workflow was introduced by merged PR #146, commit `32d39b4e1a3dc4ec354d695e55590b8bc3b760cc`.

GitHub [Actions run #47936765265](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47936765265), triggered by `workflow_dispatch` on `main`, **completed success**. Job `guard-main` passed and job `verify-production-secret-presence` passed. The latter logged only `Production Resend key: PRESENT (value was not accessed)` and expressly confirmed no email sent, Worker mutation, or other secret changes. The PR-context regression job was correctly skipped on manual dispatch.

**Precise scope:** protected GitHub Environment `RESEND_API_KEY` exists and can be resolved by authorized Actions jobs. This does **not** prove the key's real Resend validity or authorize installing it into production Cloudflare Worker. Previous production Worker inspection found **no** `RESEND_API_KEY` or `EMAIL_FROM` bindings; do not conflate with this newly verified **GitHub Actions** credential. Production application email remains deployment-pending and overall five-gate release remains **NO_GO** pending isolated Nipe restore, live merchant settlement, payment and role acceptance and exact-commit owner release authorization.


## Protected Resend production-key provider/inbox QA passed, 7 December 2026, 22:51 UTC

**Actions evidence:** [Run #47938384126](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47938384126) on `main`, workflow introduced by merged PR #147, commit `53d1b38fcbb9a52019050da3f370a20af6e557b7`.

- Manual owner-approved branch/intent guard passed. Protected environment `edusentia-worker-production` approval and one-message job passed; the PR-only synthetic test job was correctly skipped on manual dispatch.
- Sanitized Actions job log reported `category=OWNER_INBOX_PROVIDER_ONLY_QA`, `sender=Edusentia <no-reply@notify.edusentia.com>`, masked recipient `in***@edusentia.com`, `requested=true`, `accepted=true`. GitHub did not log a Resend API key.
- **Owner independently confirmed** the expected message **"Edusentia transactional sender QA"** was received in the real `info@edusentia.com` Zoho inbox.
- **Acceptance:** protected **PRODUCTION Resend API credential → Resend provider → owner Zoho business inbox** is **PASSED** for one controlled provider-only QA message. Resend accepted the request and owner confirmed inbox receipt. No student/school records, real applicant links or commercial contacts were involved.
- **Boundary:** job expressly reported `worker_secret_installed=false`, `public_onboarding_enabled=false`, `payment_enabled=false`. The production Cloudflare Worker still needs controlled installation of its `RESEND_API_KEY` and `EMAIL_FROM` bindings, a separate Worker-level transactional flow acceptance, isolated Nipe recovery acceptance and other launch gates. No Worker deployment was performed and overall commercial release remains **NO-GO**.



## Resend undeployed Worker candidate initial failure and lockfile-free repair, 8 December 2026

- **Initial protected manual dispatch:** [Actions run #47940208436](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47940208436) completed **FAILURE**, but owner main/explicit-action guard passed. `prepare-undeployed-version` failed at its `npm ci --ignore-scripts --no-audit --no-fund` step with npm **EUSAGE** because the existing repository has no `package-lock.json`. The secret-staging Node script was never executed and the failed run did **not** create any Cloudflare Worker version or change live traffic. Do **not** rerun that failed SHA.
- **Root-cause repair:** [PR #149](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/149), merged as main commit `607781646b4c569d3427e9405630d8ed4d4c1bd5`, replaces the failing install with `npm install --ignore-scripts --no-audit --no-fund --package-lock=false`, asserts pinned Wrangler `4.135.0`, verifies the installed binary, and adds a direct no-secret installation proof to the PR's regression job.
- **Independent fixed-code acceptance:** [CI run #47941043693](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47941043693) passed all **8/8** safety regression tests AND the actual lockfile-free pinned Wrangler installation. General Worker quality CI and Teacher Library validation completed successfully; all PR check runs passed. Merging this workflow-only change did not trigger production Worker deployment.
- **Current next action:** New owner-approved **manual** execution of the protected workflow on `main` with `CREATE_UNDEPLOYED_VERSION`, not a rerun of the old failed run. Record its actual logs and compare Cloudflare Worker deployment metadata before claiming a staged candidate exists. Creating an undeployed version is permitted **only** with the existing environment reviewer approval. **Never** interpret this as authority to shift production traffic or enable applicant login, live Paystack or public school onboarding.
- **Status:** Production Worker Resend candidate **not yet confirmed prepared**; public Worker application email **not yet activated**; overall five-gate production **NO-GO**.


## Protected Resend undeployed Worker candidate successfully created, 8 December 2026, 06:26 UTC

**Verified GitHub Actions run** [#48002167333](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48002167333), manual dispatch on `main`, exact protected source commit `607781646b4c569d3427e9405630d8ed4d4c1bd5`. All guards, pinned Wrangler dependency install and protected `prepare-undeployed-version` job passed. GitHub log at 06:26:24 UTC recorded these allowlisted facts:

```json
{
  "candidate_created": true,
  "deployed_traffic_unchanged": true,
  "original_required_secret_names_preserved_by_preflight": 7,
  "no_payment_or_applicant_switch_changes": true,
  "no_production_release_approved": true,
  "sender_binding_type": "secret_text",
  "no_secret_values_logged": true
}
```

The approved script used one `wrangler versions secret bulk` operation to stage production `RESEND_API_KEY` and `EMAIL_FROM` in an **UNDEPLOYED** Cloudflare Worker version. The control compared deployed Worker version IDs and traffic percentages before and after and found no change. **No live Worker deployment, payment, applicant account, Neon/R2 modification or student data use occurred.**

**Evidence remaining:** The CLI raw output and candidate version ID were intentionally not printed. Independent Cloudflare **version-metadata readback** is needed to identify the candidate ID, verify both binding types and seven inherited essential secret names, and prove the candidate remains outside active traffic in a separate check. Read-only follow-up prepared in [PR #150](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/150). This is not permission to publish the version or claim applicant email ready.

**Production decision remains NO-GO** until Nipe confidential complete encrypted archive restore, backup-engine resilience, multischool role and applicant authentication proof, real Paystack Live settlement and protected release gates all pass.


## Deployment-scoped Cloudflare Resend candidate readback correction, 8 December 2026

- Owner-approved Cloudflare read-only audit [run #48005233465](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48005233465) was **FAILURE**, exact sanitized code `AUDIT_FAILED stage=active-worker-bindings reason=LIVE_EMAIL_BINDINGS_UNEXPECTED`. Owner environment and main-only access guards passed, and the audit performed only GET requests. No deployment or secret mutation occurred.
- **Audit design flaw identified:** the script used `GET /workers/scripts/{worker}/settings` to infer the currently deployed Worker's bindings. That unversioned API reports script and version settings and may represent the **latest staged version**, not necessarily the version in active traffic. The protected `wrangler versions secret bulk` can create an undeployed version with Resend bindings while the previous deployment continues serving requests. Therefore `/settings` containing `RESEND_API_KEY` does NOT, alone, show the new version is live.
- **Correct independent test:** [PR #152](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/152) reads newest deployment IDs and percentages, GETs `/versions/{id}` for **each deployed version** (including 0% overrides) to require original protected secrets, R2 and disabled merchant/applicant switches without Resend bindings, GETs the exact candidate version for both Resend bindings, then re-reads deployments to prove no concurrent traffic shift. It never reads secret values or changes resources. Synthetic CI verified this comparison with 13 targeted passing tests.
- **Interpretation:** The owner-protected Resend candidate still exists according to the successful staging run #48002167333; the independent version binding readback remains **pending** until PR #152 is merged and a NEW protected `AUDIT_ONLY` run on `main` succeeds. Do not recreate or deploy Worker version because of this audit false positive.
- Commercial five-gate production **NO-GO** remains in force. Cloudflare authoritative reference: https://developers.cloudflare.com/workers/versions-and-deployments/ .


## Independent Cloudflare Resend candidate audit PASSED, 8 December 2026, 07:23 UTC

- **Source:** owner-approved protected [GitHub Actions run #48009785584](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48009785584), December 8, 2026, completed **SUCCESS** on `main`, reviewed exact commit `26d2bc5c8c6d33f18dbb06cea87c7d23a5abce36`. Both `manual-main-guard` and `verify-cloudflare-versions` passed; job used only GET requests and never read/printed secret values.
- **Exact candidate ID:** `ebdf6cd1-214e-4106-bbf8-a48bdefba4ca`, created `2026-12-08T06:26:23.356351Z` in existing Cloudflare Worker `edusentia-enterprise-neon-api`, originating from protected candidate creation [run #48002167333](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48002167333).
- **Allowlisted output:** `outcome=PASS_UNDEPLOYED_CANDIDATE`, `candidate_secret_binding_count=10`, `candidate_resend_secret_present=true`, `candidate_email_from_secret_present=true`, `original_worker_secrets_present=true`, `staged_payments_and_onboarding_disabled=true`, `active_worker_email_bindings_absent=true`, `active_deployed_versions_inspected=1`, `active_deployment_stable_after_recheck=true`, `candidate_serving_production_traffic=false`, `secret_values_read_or_logged=false`, `commercial_release_status=NO_GO`.
- **Acceptance:** The provider/inbox QA was already verified in [run #47938384126](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47938384126); now the production Resend key and `EMAIL_FROM` bindings have been independently inspected in a **separately staged but UNDEPLOYED** Worker version, and the current active Worker version is confirmed unchanged. **Credential version staging gate PASSED; live Worker sender test is NOT PASSED** because that candidate is not serving production traffic.
- **Do not deploy, shift traffic, activate applicant registration, enable Paystack Live, or change Nipe tenant data** on the strength of this isolated infrastructure acceptance. Continue five-gate production **NO_GO** pending confidential real Nipe cleanroom restore, resilient backup engine evidence, authenticated tenant/role isolation, actual commercial settlement and owner-approved exact-commit rollback-ready release.


## Nipe isolated cleanroom recovery engineering contract, 8 December 2026

**Owner direction:** Assistant owns the engineering and guarded restore execution; owner only needs to approve or provision truly private credentials when required. No new Cloudflare, Resend, Zoho or Neon account is needed.

**Independent Neon target audit (read only):** Project `damp-bird-25634962`, protected recovery branch `br-withered-mode-bezu6i5q`, dedicated database `edusentia_nipe_disaster_recovery_20261207`, Neon QA host `ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech`, **0 application tables**. Production Nipe `edusentia_nis_000001` in distinct project `calm-grass-25059501` has 289 application tables; its production host is `ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech`. No source or destination SQL mutation was performed.

**Archive source evidence reverified:** [Actions #47854034766](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47854034766) reports full encrypted offsite copy **96/96 objects, 167510516 bytes, readback and ciphertext SHA256 verification PASS**, source unchanged; note explicitly `backup_status=not_tested` and no independent Neon restore. Approved encrypted Nipe full backup ID `ae0773aa-fb8d-4b54-bf3e-b207e5ec9d96`.

**Repository implementation root cause:** `worker/src/backup-service.ts` exports an AES-256-GCM `NISB2` manifest, encrypted gzip+JSON table payload and individually encrypted R2 objects, not a PostgreSQL dump. `worker/src/restore-service.ts` performs in-place, authenticated, state-clearing tenant restore, which MUST NOT be executed on production Nipe for certification. Production `BACKUP_ENCRYPTION_KEY` is protected inside Cloudflare Worker. Unprivileged Neon connector source SQL to `public.backup_exports`/`public.backup_storage_objects` returned `permission denied` (42501), even using available provisioner-login role. Do not silently escalate or export the key.

**Completed safe engineering:** [PR #153](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/153) merged as `cd0c10e48b5929f5c61e01f91e363a8397790796`. It adds source-/destination-locked recovery contract, synthetic NISB2 decryption and authenticated manifest/database/R2 verification, traversal/checksum/row-count rejection, and a synthetic-only CI workflow. **8/8 targeted tests PASS**, along with repository Worker Quality Gate and Teacher Library validations. No real Nipe archive decryption, recovery schema installation, tenant data import or Worker deployment performed.

**Next required engineering:** provision strictly isolated QA schema and a trusted nonproduction key-held restore executor through an owner-approved protected path; restore real encrypted archive only into isolated QA database and quarantined R2, compare row/R2 manifests, verify tenant isolation, measure RPO/RTO and rollback. The source encryption secret must remain protected. **Gate 1 remains NOT PASSED** until that real restoration succeeds, and all commercial/production gates remain **NO_GO**.
