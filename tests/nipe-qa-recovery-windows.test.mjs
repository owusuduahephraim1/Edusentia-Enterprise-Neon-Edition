import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const content=readFileSync('scripts/nipe-qa-recovery-windows.ps1','utf8');
test('Windows launcher stays preflight-only by default and never imports school records',()=>{
 assert.match(content,/param\(\[switch\]\$ApplySchemaOnly\)/);
 assert.match(content,/& node \$EntryPoint --preflight/);
 assert.match(content,/& node \$EntryPoint --apply-qa-synthetic-schema-only/);
 assert.doesNotMatch(content,/DROP\s+DATABASE|ALTER\s+DATABASE|TRUNCATE\s+TABLE|wrangler\s+deploy|BACKUP_ENCRYPTION_KEY/i);
});
test('source and destination are locked to the expected QA database identifiers',()=>{
 for(const piece of ['damp-bird-25634962','br-withered-mode-bezu6i5q',
 'edusentia_qa_000001','edusentia_nipe_disaster_recovery_20261207',
 'ep-wandering-feather-bect5esb.c-9.us-east-2.aws.neon.tech']){
  assert.ok(content.includes(piece));
 }
 assert.ok(!content.includes('calm-grass-25059501'));
 assert.ok(!content.includes('edusentia_nis_000001'));
});
test('password-containing QA URLs are entered with hidden prompts and cleaned up',()=>{
 assert.match(content,/Read-Host -AsSecureString/);
 assert.match(content,/SecureStringToBSTR/);
 assert.match(content,/ZeroFreeBSTR/);
 assert.match(content,/Remove-Item -LiteralPath "Env:\\\$name"/);
 assert.doesNotMatch(content,/Write-Host\s+\$env:NIPE_QA/);
 assert.doesNotMatch(content,/Set-Content|Out-File|Add-Content|Start-Transcript/);
});
test('schema write requires exact target and explicit typed authorization',()=>{
 assert.match(content,/if \(\$ApplySchemaOnly\)/);
 assert.match(content,/\$targetConfirmation -cne \$Target/);
 assert.match(content,/\$actionConfirmation -cne 'APPLY-SCHEMA-ONLY-TO-NIPE-QA'/);
 assert.match(content,/NIPE_QA_TARGET_PROTECTED_ATTESTATION/);
 assert.match(content,/NIPE_QA_SYNTHETIC_SOURCE_CONFIRM/);
});
test('local preflight and write mode require appropriate runtime clients',()=>{
 assert.match(content,/Get-Command node/);
 assert.match(content,/Get-Command psql/);
 assert.match(content,/Get-Command pg_dump/);
 assert.match(content,/nodeMajor -lt 22/);
 assert.match(content,/\[int\]\$Matches\[1\] -lt 17/);
});
