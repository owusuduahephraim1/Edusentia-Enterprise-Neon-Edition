# Edusentia: constructive STAGING master DATABASE_URL attestation (9 December 2026)

## Why this is necessary

Protected two-track QA GitHub Actions run [#5](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48318388106) passed both read-only jobs. It checked the serving Cloudflare staging version has Resend, EMAIL_FROM, TURNSTILE_SECRET, HTTPS canonical staging link and disabled commercial and applicant activation. Four original uncertain Paystack TEST transactions were all provider `not_found`; their local records remain untouched.

**That metadata audit does not prove the value of Cloudflare's write-only `DATABASE_URL`.** The existing read-only public school resolver also provides negative Nipe isolation evidence, not a unique positive QA database proof.

The independent Neon QA project is `damp-bird-25634962`, branch `br-cool-sun-be6i7z3v`, master database `edusentia`, direct host `ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech`. The restricted Worker login is `edusentia_worker_login`. A Neon SQL read established `current_setting('neon.project_id',true)` and `current_setting('neon.branch_id',true)` return those expected identities. The QA control plane has exactly one synthetic `QA_EDUSENTIA_BILLING` tenant and no `NIS-000001` control tenant.

## Prepared, not executed

The new `qa-staging-master-db-attestation.yml` workflow uses the existing `teacher-library-staging` protected environment, existing `TEACHER_STAGING_WORKER_NEON_URL` secret and approved `TEACHER_STAGING_NEON_HOST` variable. The script verifies the URL in process memory and authenticates to that exact QA database. It requires the expected project, branch, database, restricted role, one synthetic tenant and zero Nipe tenant records.

**Only after that preflight passes** and a fresh Cloudflare serving-version safety audit succeeds, a separate owner-only, main-branch, explicit manual action may prepare a new `DATABASE_URL` on **`edusentia-enterprise-neon-api-staging`**, using `wrangler versions secret put ... --env staging`. The value is piped over stdin and never printed or stored in the repository. This creates an **undeployed staging candidate** and must not change serving traffic.

The workflow snapshots every existing staging binding (only names/types and one-way fingerprints of nonsecret metadata), requires exactly one serving baseline version, then compares the candidate's entire non-target binding fingerprint and safety flags against that baseline. The original approved `EMAIL_FROM`, Turnstile, R2, Resend and Paystack bindings must survive. **Only a matching candidate may be deployed** with `wrangler versions deploy candidate@100% --env staging`. A final check verifies that the exact candidate is serving at 100%, with other bindings preserved, before the protected applicant-config audit and negative Nipe resolver probe run. If the candidate differs, the workflow fails before any staging deployment.

A fully successful protected run provides constructive evidence of the installed *staging master binding*, rather than guessing an existing encrypted value. The protected manual job is a staging configuration change, not a read-only action.

## Release boundaries

- The proposal remains a **Draft PR pending review**. Its pull-request checks are synthetic only; no credential or Cloudflare operation happens before an explicitly approved protected manual run on main.
- **Do not** run in a general PR, on production, or with any `c-7` / cloned Nipe branch.
- The stage-only master reset does **not** attest a separate `PROVISIONER_DATABASE_URL`, `LICENSE_RENEWAL_DATABASE_URL` or other database-bearing secret. Those require independent QA-only proof before full provisioning or renewal testing.
- Preserve the already configured Resend sender, official staging-only Turnstile test secret, R2 bucket, Access gate, signed webhooks and disabled checkout flags.
- No applicant is registered, verification email sent, Paystack charge started, billing order altered, licence enabled or Nipe production record touched.
- The draft applicant resend fix [#162](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/pull/162) must remain separately reviewed for staging. Do not merge casually because Worker source deployment can target production.
- Paid school GO, applicant GO and legal/finance/security acceptance all remain **NO-GO**.
- Independent complete disaster recovery remains **owner-deferred**; existing backup safeguards remain active.

## Owner sequence after review

1. Review the draft PR, its synthetic checks and the protected target. Only merge the workflow when satisfied it does not change Worker runtime or production settings.
2. Run the new workflow manually on `main` with action `ATTEST_AND_REBIND_STAGING_ONLY` and approve `teacher-library-staging` environment.
3. Inspect results of both safety audits and the staging negative-isolation probe. A failed run is **not** an attestation; do not start applicant E2E.
4. Separately attest `PROVISIONER_DATABASE_URL` and any renewal connection. Then obtain staged applicant activation approval and run real controlled email link redemption, Basic/JHS and SHS provisioning, and Paystack TEST-only signed webhook/licence E2E.

Owner-managed secret values remain in GitHub protected secrets/Cloudflare only. Never place a URL, password, token, verification link or MFA code in an issue, screenshot, Actions output or chat.
