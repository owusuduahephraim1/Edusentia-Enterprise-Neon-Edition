#!/usr/bin/env bash
# PR only. No secrets, network deployment, or change to the dispatch contract.
set -euo pipefail
test "$GITHUB_EVENT_NAME" = pull_request
test "$GITHUB_REPOSITORY" = owusuduahephraim1/Edusentia-Enterprise-Neon-Edition
root="$PWD"
live=9577ab4ac9457629c94c85e73aefa60c7ffdf79c
review=ed24332ab1e8f9394c890e13646f7f3537a89e29
historical=b74806aca62e133a33f7e3014c4696d1f6c4ffbb
# Exact feature code only. Fail on any further Worker edits, including billing and auth.
git -C source diff --exit-code --quiet "$review" HEAD -- worker
test -z "$(git -C source status --porcelain --untracked-files=all -- worker)"
git -C source diff --exit-code --quiet "$live" HEAD -- worker ':!worker/src/fcm-http-v1.ts' ':!worker/src/index.ts' ':!worker/src/routes.ts' ':!worker/src/smart-push-dispatcher.ts' ':!worker/src/smart-push-enrollment.ts' ':!worker/src/smart-reminders.ts' ':!worker/src/types.ts' ':!worker/wrangler.jsonc'
git -C source worktree add --detach "$root/historical" "$historical"
mkdir "$root/rebuild"
git -C source worktree add --detach "$root/rebuild/source" "$live"
git -C source worktree add --detach "$root/rebuild/baseline" 832bda7638826700313c18996e1357ca3efa62f5
git -C source worktree add --detach "$root/rebuild/candidate" a99447274d9ddabd3a925049c6926878c095fe02
# Verify the reviewed policy route and current billing independently.
cmp historical/worker/src/routes.ts rebuild/source/worker/src/routes.ts
cmp source/worker/src/subscription-billing.ts rebuild/source/worker/src/subscription-billing.ts
cmp source/worker/src/applicant-onboarding.ts rebuild/source/worker/src/applicant-onboarding.ts
node --input-type=module <<'NODE'
import fs from 'node:fs';
import assert from 'node:assert/strict';
const policy=p=>{
  const s=fs.readFileSync(p+'/worker/src/routes.ts','utf8');
  const a='  if(method==="POST"&&p==="/api/settings/report-publication"){';
  const b='  if(method==="POST"&&p==="/api/settings/school"){';
  assert.equal(s.split(a).length,2);
  assert.ok(s.indexOf(b)>s.indexOf(a));
  return s.slice(s.indexOf(a),s.indexOf(b));
};
assert.equal(policy('source'),policy('historical'));
NODE
cd rebuild
cd source
npm install --ignore-scripts --no-audit --no-fund
cd ..
node --input-type=module -e "import {buildReviewedRouteCandidate} from './source/scripts/sba-schoolwide-owner-route-release.mjs';buildReviewedRouteCandidate()"
cd candidate
npm install --ignore-scripts --no-audit --no-fund
cd worker
npx --yes wrangler@4.151.3 deploy --dry-run --outdir "$RUNNER_TEMP/bundle"
node --input-type=module <<'NODE'
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const path=process.env.RUNNER_TEMP+'/bundle/';
const sha=x=>createHash('sha256').update(x).digest('hex');
const files=fs.readdirSync(path,{recursive:true}).filter(f=>/\.m?js$/.test(f)).sort((a,b)=>a.localeCompare(b)).map(f=>[f,sha(fs.readFileSync(path+f))]);
if(!files.length)throw Error('missing JavaScript');
console.log('INVENTORY',JSON.stringify(files),sha(JSON.stringify(files)));
if(sha(JSON.stringify(files))!=='3fd5cd9c4c421ead386835c4086f6d6b9f0450f8633b2f7dd9dc45e5a5f51470')throw Error('SOURCE_PARITY_UNVERIFIED');
console.log('EXACT_INVENTORY_MATCH');
NODE

# Compile the actual proposed Worker separately. Never promote either build.
cd "$root/source"
npm install --ignore-scripts --no-audit --no-fund
npm run check:worker
cd worker
npx --yes wrangler@4.151.3 deploy --dry-run --outdir "$RUNNER_TEMP/proposed-worker"
