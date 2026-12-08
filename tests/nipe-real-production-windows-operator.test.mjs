import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const ps=readFileSync("scripts/nipe-real-production-recovery-windows.ps1","utf8");
test("operator launcher supports exact production source, private recovery target and Cloudflare bucket steps",()=>{
 for(const action of ["ExportFullDatabase","VerifyFullDatabaseArchive",
 "RestoreIsolatedDatabaseOnly","CreatePrivateRecoveryBucket"])
   assert.ok(ps.includes(action),action);
 assert.match(ps,/br-morning-block-b5d9nn4y/);
 assert.match(ps,/calm-grass-25059501/);
 assert.match(ps,/NIPE-FULL-SNAPSHOT-READ-ONLY/);
 assert.match(ps,/RESTORE-NIPE-FULL-PG-TO-ISOLATED-DB-ONLY/);
 assert.match(ps,/CREATE-PRIVATE-NIPE-RECOVERY-BUCKET-ONLY/);
});
test("all private secrets are hidden and cleared from process after every action",()=>{
 assert.match(ps,/Read-Host -Prompt \$Prompt -AsSecureString/);
 assert.match(ps,/ZeroFreeBSTR/);
 assert.match(ps,/finally \{/);
 assert.match(ps,/foreach \(\$name in \$managed\)/);
 assert.match(ps,/\[Environment\]::SetEnvironmentVariable\(\$name,\$null,"Process"\)/);
 for(const key of ["NIS_FULL_PG_KEY_HEX","NIS_PRODUCTION_SOURCE_URL",
  "NIS_ISOLATED_DATABASE_URL","CLOUDFLARE_API_TOKEN"])
  assert.ok(ps.includes('Secret-Env "'+key+'"'));
 assert.doesNotMatch(ps,/Write-Host\s+\$env:|Write-Output\s+\$env:/);
});
test("in-place live restore action is absent",()=>{
 assert.doesNotMatch(ps,/ApplyLiveRestore|RestoreInPlace|OverwriteProductionDatabase/);
 assert.match(ps,/red live Restore backup action/);
});
