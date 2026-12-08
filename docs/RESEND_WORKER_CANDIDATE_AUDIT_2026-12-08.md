# Cloudflare undeployed Resend Worker candidate acceptance, 8 December 2026

## Proven protected staging

- Owner's authorized [Actions run #48002167333](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48002167333), 8 December 2026 at **06:25:53 UTC**, completed SUCCESS from `main` at Git commit `607781646b4c569d3427e9405630d8ed4d4c1bd5`.
- Protected `edusentia-worker-production` reviewer approval was obtained.
- `prepare-undeployed-version` executed and succeeded. Sanitized log at 06:26:24 UTC explicitly recorded `candidate_created=true`, `deployed_traffic_unchanged=true`, `original_required_secret_names_preserved_by_preflight=7`, `no_payment_or_applicant_switch_changes=true`, `no_production_release_approved=true`, `no_secret_values_logged=true`.
- The candidate staged **two** protected Cloudflare Worker `secret_text` bindings in one operation: `RESEND_API_KEY` (working production Resend sending-only key) and `EMAIL_FROM` (configured as `Edusentia <no-reply@notify.edusentia.com>`). This run created **one UNDEPLOYED candidate version** only, without changing the existing live traffic.
- The log deliberately did not expose the returned candidate version ID or raw Wrangler response, so **the precise Cloudflare version ID and bindings have not yet been independently read back**.
- This is not a production deploy and is not an applicant Worker email acceptance. Production remains **NO_GO**.

## Read-only independent Cloudflare version inspection

Cloudflare API official documentation supports:
- List Worker versions: `GET /accounts/{account_id}/workers/scripts/{script_name}/versions`
- Fetch one version: `GET /accounts/{account_id}/workers/scripts/{script_name}/versions/{version_id}`
- List Worker deployments: `GET /accounts/{account_id}/workers/scripts/{script_name}/deployments`
- Determine the actual deployed version ID(s) from deployment metadata; read their bindings via `GET /accounts/{account_id}/workers/scripts/{script_name}/versions/{version_id}`. Do not infer live traffic from the unversioned `/settings` endpoint.

The new main-only `.github/workflows/resend-undeployed-candidate-audit.yml` requires an explicit `AUDIT_ONLY` manual dispatch, protected reviewer approval, and the **existing** Cloudflare account token. It never reads Resend key values or requires that token in its environment, never sends emails, never writes Cloudflare settings, and never reads Neon/school data.

The script locates the one version created within **06:26:10 to 06:27:45 UTC** on 8 December (matching the proven run), then demands a fresh version-detail response showing:
- `RESEND_API_KEY`, `EMAIL_FROM` and the **seven critical pre-existing bindings** all typed `secret_text`;
- Existing `OBJECTS` R2 binding preserved;
- `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`, `BILLING_CHECKOUT_ENABLED=false`, and public applicant login not enabled;
- Candidate version ID **absent from the currently deployed live traffic IDs**, and each version referenced by the newest actual deployment still lacks Resend sender bindings.

The audit logs only allowlisted metadata: version ID, timestamp, number of secret bindings and booleans. The audit reads the live deployment again at the end to reject any intervening traffic change. It refuses to continue if candidate selection is ambiguous, bindings cannot be inspected, any commercial controls differ, or the candidate is deployed.

## Owner test handoff

After CI review and merge, open GitHub Actions → **Audit undeployed Resend Worker candidate bindings (read-only)**, select `main` and `AUDIT_ONLY`, and approve `edusentia-worker-production` environment. Compare its sanitized result to the production acceptance record. Do not rerun the previous candidate-creation workflow, because that would attempt a second Worker version.

**Critical:** This audit is not permission to deploy the staged version. Real encrypted Nipe archive restoration, multi-school backup engine validation, role and applicant replay acceptance, Paystack merchant commercial evidence, and exact-commit reviewed release remain separately required.

## Failed first read-only audit and safe diagnostic repair, 8 December 2026

Owner-approved [Actions run #48003914415](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48003914415) entered through the expected `main`/ `AUDIT_ONLY` guard and the required environment review. `verify-cloudflare-versions` failed within the Node script with the intentionally opaque `Cloudflare version audit FAILED CLOSED` message. There was no mutation step; **the failed job neither created nor deployed a Worker version**. This **does not** invalidate the earlier successful candidate staging run #48002167333, but it also does **not** independently certify candidate bindings.

The prior diagnostic suppressed all error reasons, which prevents distinguishing expired Cloudflare permissions, HTTP 403 on the versions endpoints, a list schema difference, ambiguous candidate selection, or an unexpected binding. Therefore, do not guess the cause or request broader Cloudflare scopes in advance.

The follow-up changes only the **read-only script and its tests**, retaining the same protected workflow and GET-only operations. It replaces parallel requests with clearly sequenced phases: `versions-list`, `deployments-list`, `live-settings`, `candidate-select`, `deployment-match`, `active-worker-bindings`, `candidate-version-get` and `candidate-version-bindings`. When an audit fails, it prints only a fixed phase and a sanitized reason code, such as `HTTP_403`, `VERSION_LIST_SCHEMA` or `CANDIDATE_BINDINGS_INVARIANT`. **Raw Cloudflare API error bodies, credentials, request URLs and binding values remain suppressed.**

After the corrective PR passes review and merges, trigger a **NEW** manual `AUDIT_ONLY` run from `main`. Do not rerun the old failure SHA. If the result indicates missing permissions, determine only the minimum existing-account Cloudflare permission actually required by the named endpoint; do not create an additional account or rotate existing credentials. If it indicates a version response difference, fix only the parser and rerun synthetic tests. Never install another candidate version to repair this read-only audit.

Production status remains **NO_GO**.

## Correct diagnosis of LIVE_EMAIL_BINDINGS_UNEXPECTED (8 December 2026)

User reported [run #48005233465](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/48005233465), `AUDIT_FAILED stage=active-worker-bindings reason=LIVE_EMAIL_BINDINGS_UNEXPECTED`. The main-only guard and protected reviewer passed; GET-only audit exited before its candidate version readback. **No Worker or secret was changed** by the failed audit.

**Cause of the audit mismatch:** the original audit classified the unversioned `/workers/scripts/{name}/settings` binding list as *actively deployed*. But Cloudflare distinguishes **versions** (stored code/bindings) from **deployments** (versions handling actual traffic). Creating an undeployed candidate can update the latest script settings even while the active deployment continues to route to an earlier version. Consequently the unversioned settings response is **not sufficient evidence** that Resend is live. The error requires version-specific verification, not another secret installation or immediate rollback.

**Repaired verification:** select the newest deployment by the API's `created_on` timestamps (fail closed if chronology ambiguous); inspect the **specific version ID(s)** in that deployment, including any 0% variant that can be selected by version override; demand seven protected Worker secret names, original R2 binding, disabled Paystack and applicant flags, and absence of Resend bindings in those active versions. Then independently inspect the exact 06:26 UTC undeployed candidate version for both `RESEND_API_KEY` and `EMAIL_FROM`. Re-fetch the deployment list and fail if the active deployment ID, version IDs, or percentages changed during readback.

Only GET requests. No Cloudflare version PUT/POST/PATCH, credential value, database access, email or payment traffic. The candidate remains **not yet independently accepted** until this revised audit completes; **production launch NO_GO**.

Cloudflare authority: https://developers.cloudflare.com/workers/versions-and-deployments/ and https://developers.cloudflare.com/api/resources/workers/subresources/scripts/ .
