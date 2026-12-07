import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const file=readFileSync('.github/workflows/resend-production-secret-preflight.yml','utf8');

test('never autodeploy on push or PR; review only on manual dispatch from main',()=>{
  assert.match(file,/workflow_dispatch:/);
  assert.match(file,/pull_request:/);
  assert.doesNotMatch(file,/\n  push:/);
  assert.match(file,/test "\$REF" = 'refs\/heads\/main'/);
  assert.match(file,/test "\$CONFIRMATION" = 'READ_ONLY'/);
});
test('protected environment must gate access to secret',()=>{
  assert.match(file,/name: edusentia-worker-production/);
  assert.match(file,/needs: guard-main/);
  assert.match(file,/secrets\.RESEND_API_KEY != ''/);
});
test('no email, secret extraction, deploy, config mutation, or production database changes',()=>{
  assert.doesNotMatch(file,/wrangler (?:deploy|secret)/i);
  assert.doesNotMatch(file,/curl .*resend/i);
  assert.doesNotMatch(file,/gh secret set|secret put|secret list|database\/migrations/i);
  assert.doesNotMatch(file,/\becho.*\$RESEND_API_KEY\b|\becho.*\$\{\{ secrets\.RESEND_API_KEY \}\}/i);
  assert.match(file,/No email sent\. No Worker or secret changes made\./);
});
