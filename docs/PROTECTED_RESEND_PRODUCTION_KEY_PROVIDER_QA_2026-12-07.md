# Production Resend key: controlled provider-only QA

Date: 7 December 2026. **Scope:** One real provider-only mail to the owner-controlled business mailbox `info@edusentia.com`. No applicant registration, verified-token links, real school users, production Worker release, Neon access, Cloudflare DNS, Paystack or licence modifications.

## Current evidence

- GitHub Actions protected environment `edusentia-worker-production` restricts to `main`, owner-approved reviewer and no administrator bypass; user screenshot confirmed protections saved.
- Owner added environment secret `RESEND_API_KEY` and confirmed protected [read-only run #47936765265](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47936765265) PASSED.
- Zoho business mailbox `info@edusentia.com` independently tested Gmail → Zoho and Zoho → Gmail and MX/SPF/DKIM/DMARC validation.
- Resend `notify.edusentia.com` was verified in owner's provider dashboard, and prior staging key sent two reported delivered emails. This still does NOT establish new production key validity or Worker configuration.
- Production Cloudflare Worker currently lacks `RESEND_API_KEY` and `EMAIL_FROM` bindings; cannot claim applicant email readiness. Previous five-gate read-only audit stayed NO-GO.

## Why this test is safe

- GitHub Actions workflow `.github/workflows/resend-production-provider-qa.yml` is **manual only for sending**. On PRs it runs synthetic tests with no secrets. On `workflow_dispatch`, a guard checks branch `main` and explicit `SEND_ONE_QA_EMAIL`.
- The sending job references the **existing protected production environment** and requires its separate reviewer approval to access the key. Its fixed sole recipient is `info@edusentia.com`. Sender is `Edusentia <no-reply@notify.edusentia.com>`.
- Reuses repository `runResendDomainSmoke` for a single Resend POST, a deterministic run-ID idempotency key, controlled body without school data, masked recipient and safe error logging. It does not invoke Worker registration, change Cloudflare settings, or read Neon.
- If HTTP response is ambiguous, do NOT rerun until provider Logs/Emails and owner inbox are checked. A second new workflow_dispatch has a different run ID and constitutes another explicit send.
- Success from Resend HTTP API is **provider acceptance** only; final delivery needs recipient inbox and provider status evidence.

## How to execute after separate workflow-only PR merge

1. Open `Actions → Protected production Resend key, one owner-inbox provider test`.
2. Select `Run workflow`, branch `main`, input `SEND_ONE_QA_EMAIL`.
3. Approve environment access via `Review deployments` for `edusentia-worker-production`.
4. Verify the job reports `accepted=true` and does NOT log the key.
5. Confirm the message subject `Edusentia transactional sender QA` actually arrives in `info@edusentia.com`, inspect spam if necessary.
6. Only then record the **production-key provider-only** acceptance. Do not claim the Cloudflare production Worker is configured or launch is GO.

## Next separate release gate: Worker secret installation

Before any Worker release, complete the isolated Nipe encrypted archive restoration and its protected recovery evidence, plus exact-commit code review, QA role isolation, rollback acceptance and approved maintenance window. A staging-only `wrangler versions secret put` operation may prepare a **new undeployed Worker version** as supported by Cloudflare, unlike immediate `wrangler secret put`. Even preparing a version writes a Worker version, so it requires a separate owner-approved workflow and does not supersede the overall five-gate NO-GO. Publish the eventual version only after its own gates pass and observe postdeployment health.

Reference: [Cloudflare Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

**This PR intentionally adds no `worker/**` changes and does not alter `.github/workflows/deploy-worker.yml`, so merging the provider-only QA workflow does not trigger production Worker deployment.**
