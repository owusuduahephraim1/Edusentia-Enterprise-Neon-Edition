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
- Read currently deployed script settings: `GET /accounts/{account_id}/workers/scripts/{script_name}/settings`

The new main-only `.github/workflows/resend-undeployed-candidate-audit.yml` requires an explicit `AUDIT_ONLY` manual dispatch, protected reviewer approval, and the **existing** Cloudflare account token. It never reads Resend key values or requires that token in its environment, never sends emails, never writes Cloudflare settings, and never reads Neon/school data.

The script locates the one version created within **06:26:10 to 06:27:45 UTC** on 8 December (matching the proven run), then demands a fresh version-detail response showing:
- `RESEND_API_KEY`, `EMAIL_FROM` and the **seven critical pre-existing bindings** all typed `secret_text`;
- Existing `OBJECTS` R2 binding preserved;
- `PAYSTACK_MODE=disabled`, `PAYSTACK_LIVE_APPROVED=false`, `BILLING_CHECKOUT_ENABLED=false`, and public applicant login not enabled;
- Candidate version ID **absent from the currently deployed live traffic IDs**, and the deployed script's settings still lack Resend sender bindings.

The audit logs only allowlisted metadata: version ID, timestamp, number of secret bindings and booleans. It refuses to continue if candidate selection is ambiguous, bindings cannot be inspected, any commercial controls differ, or the candidate is deployed.

## Owner test handoff

After CI review and merge, open GitHub Actions → **Audit undeployed Resend Worker candidate bindings (read-only)**, select `main` and `AUDIT_ONLY`, and approve `edusentia-worker-production` environment. Compare its sanitized result to the production acceptance record. Do not rerun the previous candidate-creation workflow, because that would attempt a second Worker version.

**Critical:** This audit is not permission to deploy the staged version. Real encrypted Nipe archive restoration, multi-school backup engine validation, role and applicant replay acceptance, Paystack merchant commercial evidence, and exact-commit reviewed release remain separately required.
