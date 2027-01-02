#!/usr/bin/env bash
# Run from the reconstructed candidate immediately before the SHS overlay.
set -euo pipefail
release=$(realpath "${1:?release checkout required}")
base=eb967fba896750d9ed3c352975e30e86fe78b284
reviewed=b3d8535f94afefa081f80491a07b64df5a1500a4
paths=(auth.ts identity-admin.ts notification-dispatcher.ts routes.ts school-login.ts)
# Reject unexpected changes, including extra code in any of the five modules.
git -C "$release" diff --exit-code "$reviewed" HEAD -- "${paths[@]/#/worker/src/}"
patch=$(mktemp)
trap 'rm -f "$patch"' EXIT
git -C "$release" diff --no-ext-diff --no-renames "$base" "$reviewed" -- worker > "$patch"
test "$(git -C "$release" diff --name-only "$base" "$reviewed" -- worker | LC_ALL=C sort)" = "$(printf 'worker/src/%s\n' "${paths[@]}")"
# Apply only the reviewed hunks. A context mismatch must fail the build.
git apply --check "$patch"
git apply "$patch"
for f in identity-admin.ts notification-dispatcher.ts school-login.ts; do
  cmp "worker/src/$f" "$release/worker/src/$f"
done
grep -qF 'route.expected_user!==row.user_id' worker/src/auth.ts
grep -qF 'route.expected_tenant!==row.tenant_id' worker/src/auth.ts
grep -qF 'save_login_domain' worker/src/identity-admin.ts
