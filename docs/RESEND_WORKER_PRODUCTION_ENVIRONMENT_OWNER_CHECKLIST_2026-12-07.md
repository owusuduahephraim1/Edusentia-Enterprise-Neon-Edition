# Protected production Resend credential: owner setup and read-only acceptance

Date: 7 December 2026. Existing Edusentia GitHub repository and Cloudflare/Resend accounts only.

## Owner-provided evidence

The owner displayed the GitHub Settings → Environments → `edusentia-worker-production` page with an environment secret **named `RESEND_API_KEY`** already created. Screenshots cannot reveal key values or confirm that Resend accepts them. This environment has not yet been verified as configured with required reviewers or a main-only branch rule.

## Security steps required in GitHub environment UI

- Enable **Required reviewers**, select the actual owner-authorized release approver. Ensure `Prevent self-review` does not block the sole owner unless an independent reviewer is available.
- Uncheck **Allow administrators to bypass configured protection rules** and click **Save protection rules**.
- Set **Deployment branches and tags** to **Selected branches and tags**, with only `main` allowed.
- Keep the new `RESEND_API_KEY` restricted to this environment. Do not move it into a public repository variable, source, logs or chat.
- Never add new Cloudflare accounts or duplicate Zoho mailboxes for this setup.

## Read-only key-presence handshake

The new workflow `.github/workflows/resend-production-secret-preflight.yml` has two entry paths:
- **Pull request:** verify the workflow's security contract with Node test only. It NEVER accesses the environment or production secret.
- **Manual `workflow_dispatch`, only from `main`:** first checks branch and explicit `READ_ONLY` input. Then a job waits for environment protections. After approval, it reads **only the true/false GitHub expression** `secrets.RESEND_API_KEY != ''`; it never receives the raw key value or sends email.

This workflow must be reviewed and merged before the owner can dispatch it from `main`. It is read-only even after merge and will not trigger `deploy-worker.yml`, which listens for changes under `worker/**` and its own workflow file. The preflight does **not** install the secret in Cloudflare.

## Existing production Worker integration remains a separate protected release

The existing `deploy-worker.yml` currently has no `environment` attached to its deploy job. The actual production Worker currently lacks BOTH `RESEND_API_KEY` and `EMAIL_FROM`. Merely setting a GitHub environment secret does not add either Cloudflare Worker binding.

Later, after independent Nipe isolated restore, QA isolation and code-review gates pass, prepare a dedicated, owner-authorized production sender installation that:
1. Binds to `edusentia-worker-production` with its approval.
2. Validates the exact sender identity `Edusentia <no-reply@notify.edusentia.com>` and confirms Resend domain verification.
3. Installs the production Resend key in the Cloudflare Worker through an authorized, single-purpose, audit-logged deploy. Remember that `wrangler secret put` can immediately create a new Worker version, so a separate release window and rollback are mandatory.
4. Runs one controlled real QA email, verifies provider status and inbox, and proves the Worker flow with synthetic-only test data before any public applicant activation.

The Zoho business mailbox `info@edusentia.com` is independently verified and does NOT provide the application Resend sending key.

**Do not merge the future Worker-changing release, activate applicant onboarding, change Paystack mode, send live school registration mail, or claim a full production GO based solely on environment setup.**
