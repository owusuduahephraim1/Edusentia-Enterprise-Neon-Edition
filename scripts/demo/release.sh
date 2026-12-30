#!/usr/bin/env bash
# A deferred backend release can be green without publishing anything.
# Require the live domain and immutable preview verification step.
set -euo pipefail
api="repos/$GITHUB_REPOSITORY/actions"
runs=$(gh api "$api/workflows/deploy-cloudflare-app.yml/runs?branch=main&status=success&per_page=50" \
  --jq '.workflow_runs[] | [.id,.head_sha,.head_repository.full_name,.head_branch] | @tsv')
while read -r id sha repo branch; do
  [[ "$repo" == "$GITHUB_REPOSITORY" && "$branch" == main && "$sha" =~ ^[a-f0-9]{40}$ ]] || continue
  steps=$(gh api "$api/runs/$id/jobs" --jq '.jobs[] | select(.conclusion=="success") | .steps[] | select(.conclusion=="success") | .name')
  if grep -Fxq 'Verify actual app.edusentia.com frontend hashes and renewal files' <<<"$steps"; then
    echo "sha=$sha" >> "$GITHUB_OUTPUT"
    echo "Using verified Cloudflare application release $sha (run $id)"
    exit 0
  fi
done <<<"$runs"
echo '::error::No verified main Cloudflare application release found. Keeping the existing public deployment.'
exit 1
