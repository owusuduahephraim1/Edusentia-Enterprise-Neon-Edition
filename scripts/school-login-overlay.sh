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
# The combined Worker already exports resetPassword and retains guardian MFA.
# Verify the entire pre-login state survives a reverse application in scratch.
scratch=$(mktemp -d)
trap 'rm -f "$patch"; rm -rf "$scratch"' EXIT
mkdir -p "$scratch"/{before,after}/worker/src
test ! -e worker/src/school-login.ts
for f in auth.ts identity-admin.ts notification-dispatcher.ts routes.ts; do
  cp "worker/src/$f" "$scratch/before/worker/src/"
done
git apply "$patch"
cp "${paths[@]/#/worker/src/}" "$scratch/after/worker/src/"
(cd "$scratch/after" && git apply --reverse "$patch")
diff -qr "$scratch/before" "$scratch/after"
grep -qF 'export async function resetPassword(' worker/src/identity-admin.ts
grep -qF 'overrides.mfa_required=member.mfa_required===true' worker/src/identity-admin.ts
for f in notification-dispatcher.ts school-login.ts; do
  cmp "worker/src/$f" "$release/worker/src/$f"
done
grep -qF 'route.expected_user!==row.user_id' worker/src/auth.ts
grep -qF 'route.expected_tenant!==row.tenant_id' worker/src/auth.ts
grep -qF 'save_login_domain' worker/src/identity-admin.ts
