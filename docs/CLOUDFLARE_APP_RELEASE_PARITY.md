# Cloudflare application Pages release parity

## Production topology

The production API Worker (`api.edusentia.com`) and static application
(`app.edusentia.com`, project `edusentia-app`) are **separate Cloudflare
services**. The GitHub Pages application is also a separate static deployment.
A successful Worker or GitHub Pages run does **not** publish assets to
`edusentia-app`.

On 5 December 2026, PR #118's Renewal Centre Worker successfully deployed,
but `app.edusentia.com` served an old `platform-saas-admin.html` referencing
`platform-admin-tables-v2` and lacked the renewal feature in its Platform
Administrator bundle. The GitHub source and GitHub Pages release were current.
GitHub's existing custom-domain SHA-256 gate failed on the mismatch
([run 47539972395](https://github.com/owusuduahephraim1/Edusentia-Enterprise-Neon-Edition/actions/runs/47539972395)).

## Safe publication

The `Deploy Cloudflare Application Pages` workflow publishes the existing
`frontend` tree to project `edusentia-app` on branch `main`, using the
existing GitHub Cloudflare account token. It verifies the Worker health endpoint,
anonymous renewal 401, project identity and production branch before mutation.
Backend-changing pushes are deferred until a **successful** production Worker
workflow. Stale commits fail closed. It never creates a new Cloudflare project,
changes a domain, changes Neon/Worker credentials, or issues licence codes.

The source asset manifest includes the Platform Admin's
`license-renewal-centre.js`, `license-renewal-centre.css` and `api-client.js`
in addition to the existing certified school and PDF.js assets. The live verifier
requires exact SHA-256 parity at `https://app.edusentia.com/` before a release is
marked successful.

An additional `cloudflare-app-release.json` records the deployed Git commit
for operational diagnostics. The independent `Verify Cloudflare application
release assets` workflow runs after the Pages publisher, not before it.

## After deployment

1. Confirm the Pages workflow and independent custom-domain verifier are green.
2. Open `https://app.edusentia.com/platform-saas-admin.html` in a newly
   loaded browser tab. A tab left open before deployment keeps its old JavaScript
   until reloaded. Use Ctrl+Shift+R if necessary.
3. Authenticate with production Platform Super Administrator MFA/AAL2 and open
   **Licensing**. Confirm the **Licence Renewal Management Centre** is rendered
   between **School licence register** and **Licence authorizations**, with the
   Nipe Professional licence unchanged and zero production renewal proposals.
4. Do **not** issue authorization codes, mutate a real school licence or enable
   Paystack as part of a read-only frontend acceptance check.
5. After any code-release window, keep the separate GitHub
   `PAYSTACK_PROD_CODE_RELEASE_APPROVED` variable **false**.

If the Cloudflare API token lacks Pages permissions or project ownership is
not `edusentia-app`, the guarded workflow stops without deploying. Grant the
required Pages permission through normal GitHub/Cloudflare administration and
rerun the safeguarded workflow. Do not paste tokens or database secrets into PRs.
