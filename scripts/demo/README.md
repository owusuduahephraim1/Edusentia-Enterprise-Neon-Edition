# Demo Play release path

The public website workflow rebuilds public-site/demo/index.html in CI after a verified main Pages release and on every website build. The checked-in HTML is the last manually approved standalone fallback. Edit shell.html for mock records and the lobby. Shared presentation belongs in frontend. Do not copy production configuration, tenant data, the API client or live payment credentials into this folder.

release.sh walks successful main app deployments and requires the completed live consistency step. A successful run with skipped deployment cannot promote held frontend code. The check job reads the selected revision separately, applies offline.patch with exact context, refreshes the CSP script hashes and exercises six roles in Chrome. Only that tested artifact is deployed. A failed build blocks publication, leaving the current site in place. Use the public workflow summary to identify the frontend revision and deployed file hash.

For local checks from the repository root use Python 3.11+, Git, Node 22, Chrome and playwright-core installed on NODE_PATH.

    python3 scripts/demo/test_build.py frontend
    python3 scripts/demo/build.py frontend public-site/demo/index.html
    node scripts/demo/smoke.cjs

services.txt inventories known literal API paths, RPC names and feature checks. Review additions against the mock handlers, including unavailable actions. Computed paths still require review and test coverage. For dependency changes review assets.json and offline adapters before approving new files. For an adapter conflict regenerate the relevant unified diff against the released module with script closing tags escaped and one extra trailing newline. Keep the synthetic service handlers and update smoke tests for new behaviour. Retry the public workflow after correcting a mismatch. For a post-release regression roll back to the previous verified deployment of edusentia-main in Cloudflare Pages and fix the adapter before republishing. This does not roll back the school application.

## Fictional schools

The school query parameter accepts private-basic (default), public-basic, private-shs or public-shs. The role fragment and view=teacher-library still work. Demo ownership is a fixed sample value. It never establishes live verification. Each school's browser storage has its own key. Reset clears that school's saved demo changes.

Keep production presentation in the verified frontend. profiles.js selects the identity, picker.js and picker.css control the lobby, funds.js simulates the public register, and paths.js supplies fictional programmes, lessons and school evidence. These are offline exercises. They send no transactions, applications or examination records. For release testing run smoke.cjs against the rebuilt HTML. It exercises every school and role at 390 and 1440 pixels.
