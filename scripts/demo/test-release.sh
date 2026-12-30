#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GITHUB_REPOSITORY=example/school GITHUB_OUTPUT="$tmp/out"
export selected=1111111111111111111111111111111111111111
export step='Verify actual app.edusentia.com frontend hashes and renewal files'
grep -Fq "name: $step" .github/workflows/deploy-cloudflare-app.yml
gh(){
  case "$2" in
    */workflows/deploy-cloudflare-app.yml/runs\?branch=main\&status=success\&per_page=50)
      printf '%s\n' "4 $selected other/school main" "3 $selected example/school test" "2 $selected example/school main" "1 $selected example/school main" | tr ' ' '\t';;
    */runs/2/jobs) echo 'Verify deployed Worker and exact renewal frontend source';;
    */runs/1/jobs) echo "$step";;
    *) exit 10;;
  esac
}
export -f gh
bash scripts/demo/release.sh > "$tmp/log"
grep -Fq '(run 1)' "$tmp/log"
grep -Fxq "sha=$selected" "$GITHUB_OUTPUT"
: > "$GITHUB_OUTPUT"
export step='Verify live deployment consistency'
if bash scripts/demo/release.sh > "$tmp/log"; then exit 1; fi
grep -q 'No verified main Cloudflare' "$tmp/log"
test ! -s "$GITHUB_OUTPUT"
echo 'Verified demo selection, including deferred, foreign and unverified runs.'
