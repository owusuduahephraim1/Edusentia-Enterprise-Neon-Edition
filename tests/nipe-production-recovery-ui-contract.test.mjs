import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const ui=readFileSync("frontend/parity-enterprise-workspaces.js","utf8");
test("checksum rehearsal never claims that production-backup data were physically restored",()=>{
 assert.match(ui,/>In-memory rehearsal<\/button>/);
 assert.match(ui,/notify\("In-memory rehearsal passed"/);
 assert.match(ui,/No recovery database or protected files were restored/);
 assert.doesNotMatch(ui,/notify\("Recovery test passed"/);
 assert.doesNotMatch(ui,/>Recovery test<\/button>/);
 // Do not alter or fabricate the backend action behind the existing UI.
 assert.match(ui,/scheduledBackup\("recovery_test",\{backup_id:id\}\)/);
});
test("the live restore action is prominently identified as destructive and distinct from rehearsal",()=>{
 assert.match(ui,/WARNING: This live restore replaces operational records/);
 assert.match(ui,/may overwrite or delete protected files/);
 assert.match(ui,/Never use it to test recovery/);
 assert.match(ui,/id="restoreZipOpen"/);
 assert.match(ui,/data-backup-recovery-test/);
});
test("unsupported full-system completeness is not advertised as verified",()=>{
 assert.match(ui,/Complete-system restoration is not yet certified/);
 assert.match(ui,/integrity verification and in-memory rehearsal/);
 assert.doesNotMatch(ui,/Create a complete encrypted school backup or restore one safely/);
});
