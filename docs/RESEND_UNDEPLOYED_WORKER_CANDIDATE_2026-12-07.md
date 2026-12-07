# Protected production Worker Resend: undeployed candidate release

**Date:** 7 December 2026. **Status:** design and CI only until owner authorizes manual protected workflow. **NOT a live Worker deployment.**

## Verified inputs

- Same GitHub repository `owusuduahephraim1/Edusentia-Enterprise-Neon-Edition`.
- Same Cloudflare account and deployed Worker `edusentia-enterprise-neon-api`.
- Same Resend account and sender `notify.edusentia.com`.
- Same single Zoho Mail Lite business mailbox `info@edusentia.com`.
- GitHub environment `edusentia-worker-production`, only `main`, protected reviewer `owusuduahephraim1`, administrator bypass disabled.
- The production Resend `RESEND_API_KEY` protected environment secret **exists** and passed [main-branch GitHub check #47936765265](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47936765265).
- Owner confirmed provider-only test mail received at `info@edusentia.com`, with GitHub [run #47938384126](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47938384126) showing `accepted=true`.
- Previous Worker inventory showed both `RESEND_API_KEY` and `EMAIL_FROM` absent **from the deployed production Worker**.
- Nipe real decrypted isolated restoration and Paystack Live settlement, owner exact prices and full role acceptance remain **NOT VERIFIED**. Production release remains **NO_GO**.

## Why an undeployed candidate, not `wrangler secret put`

Cloudflare confirms `wrangler secret put` **immediately deploys** its version. This is prohibited while the five release gates are incomplete. The supported `wrangler versions secret bulk` command creates a new **undeployed** version. One operation can set both secrets atomically, with omitted existing secrets preserved. References:

- https://developers.cloudflare.com/workers/configuration/secrets/
- https://developers.cloudflare.com/workers/wrangler/commands/workers/
- https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/deployments/methods/list/

The candidate stores both `RESEND_API_KEY` and `EMAIL_FROM=Edusentia <no-reply@notify.edusentia.com>` as Cloudflare `secret_text` bindings. A sender address is not intrinsically secret, but storing it as a secret here keeps the *two binding changes in one undeployed version*. On an eventual reviewed application code release, the source configuration should be updated to retain the intended sender binding semantics. Do not merge `worker/wrangler.jsonc` changes just to turn on email: that path triggers the live production deployment workflow.

## Guarded one-time workflow

`.github/workflows/resend-worker-undeployed-candidate.yml` is PR-test-only until explicitly dispatched on `main`. Real candidate preparation requires:
1. Verified main branch and selected `CREATE_UNDEPLOYED_VERSION`.
2. Review and approval of `edusentia-worker-production` GitHub environment.
3. Presence of the **already configured** protected GitHub Resend and Cloudflare credentials. No new Cloudflare or Resend account.
4. Live Cloudflare Worker settings read-only preflight: existing `DATABASE_URL`, `PROVISIONER_DATABASE_URL`, `SESSION_PEPPER`, `BOOTSTRAP_ADMIN_SECRET`, `TURNSTILE_SECRET`, `BACKUP_ENCRYPTION_KEY` and `BACKUP_SIGNING_SECRET` must all exist as secret bindings; existing email bindings must be absent.
5. Actual deployed flags: `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`, `BILLING_CHECKOUT_ENABLED=false`, `SCHOOL_APPLICANT_LOGIN_ENABLED` not true.
6. Read Cloudflare's deployed-version IDs/traffic percentages, then perform **one** `wrangler versions secret bulk` operation using a JSON payload streamed to stdin. No key value in command-line arguments, shell history, source, artifacts or logs.
7. Read the deployed-version IDs/traffic percentages again; fail if they differ. **The live Worker must not change**.

**Do not automatically rerun a failed/ambiguous operation**, because a candidate version may exist even if the CLI reported an error. Inspect Worker → Versions/Deployments in the **same Cloudflare account** before any retry.

The workflow uses the existing GitHub production Worker concurrency group to avoid overlapping with `deploy-worker.yml`.

## Important limitations

- The production Worker will **not be serving this new candidate**. Creating an undeployed version is only a preparatory infrastructure write.
- Preview/Version URLs may use production bindings; do not hit any student/tenant route during early testing.
- Do not use a live signup to test email. Separate QA isolation, synthetic identity, Turnstile, replay and sender flows must pass first.
- No student information, keys, Neon connection strings or actual applicant verification links in GitHub Actions logs.
- The separate official `info@edusentia.com` mailbox is already working and is not replaced.
- No `PAYSTACK_LIVE_APPROVED`, `BILLING_CHECKOUT_ENABLED`, `SCHOOL_APPLICANT_LOGIN_ENABLED` or licence flags should be activated.
- Deployment of this candidate and any permanent source/wrangler config change need a **new exact-commit approved release** with proven independent Nipe cleanroom restore, backup-engine performance, role security and rollback. Owner's earlier conditional approval applies only after those tests.

## Owner step after reviewed workflow-only merge

In GitHub Actions → **Prepare an undeployed production Resend Worker version (protected)**, manually choose `main` and `CREATE_UNDEPLOYED_VERSION`, then approve the `edusentia-worker-production` environment. This action **only creates an undeployed candidate version**, and does not send email or change production traffic.

After that run, inspect its sanitized outcome and Cloudflare deployment metadata before making any subsequent production release decision.
