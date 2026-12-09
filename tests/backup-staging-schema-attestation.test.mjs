import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {attestStagingBackupSchema,CHECK_NAMES,CERTIFIED_STAGING_HOST,STAGING_SCHEMA_SQL}
  from "../scripts/backup-staging-schema-attestation.mjs";

const safe=`postgresql://edusentia_qa_auditor:synthetic-placeholder-not-real@${CERTIFIED_STAGING_HOST}/edusentia?sslmode=require`;
test("only the exact synthetic staging auditor and TLS endpoint can be attested",()=>{
  const ok=attestStagingBackupSchema({adminUrl:safe,run:(url,sql)=>{
    assert.ok(url.endsWith("/edusentia_qa_000001?sslmode=require"));
    assert.ok(sql.includes("backup_recovery_reconcile_one"));
    return CHECK_NAMES.map(()=>"t").join("|");
  }});
  assert.equal(ok.status,"SYNTHETIC_STAGING_BACKUP_SCHEMA_CERTIFIED");
  assert.equal(ok.checks,10);
  assert.equal(ok.production_changed,false);
  for(const value of [
    safe.replace(CERTIFIED_STAGING_HOST,"neon-production.example.com"),
    safe.replace("edusentia_qa_auditor","edusentia_owner"),
    safe.replace("/edusentia?","/edusentia_nis_000001?"),
    safe.replace("sslmode=require","sslmode=disable"),
    safe.replace("synthetic-placeholder-not-real","short")
  ])assert.throws(()=>attestStagingBackupSchema({adminUrl:value,run:()=>CHECK_NAMES.map(()=>"t").join("|")}));
});
test("missing 0095, RLS, ACL or an incomplete read-only query blocks staging",()=>{
  for(const n of [1,2,4,6,7,8,9]){
    const values=CHECK_NAMES.map((_,i)=>i===n?"f":"t");
    assert.throws(()=>attestStagingBackupSchema({adminUrl:safe,run:()=>values.join("|")}),
      new RegExp(CHECK_NAMES[n]));
  }
  assert.throws(()=>attestStagingBackupSchema({adminUrl:safe,run:()=>""}),/Incomplete/);
  assert.throws(()=>attestStagingBackupSchema({adminUrl:safe,run:()=>{throw Error("QA unavailable")}}));
});
test("staging script never executes SQL writes or prints database connection credentials",()=>{
  const code=readFileSync("scripts/backup-staging-schema-attestation.mjs","utf8");
  assert.match(STAGING_SCHEMA_SQL,/to_regprocedure/);
  assert.match(STAGING_SCHEMA_SQL,/relrowsecurity/);
  assert.match(STAGING_SCHEMA_SQL,/trg_backup_recovery_reconciliation_immutable/);
  assert.match(STAGING_SCHEMA_SQL,/not has_table_privilege/);
  assert.match(STAGING_SCHEMA_SQL,/p\.oid=to_regprocedure/);
  assert.match(STAGING_SCHEMA_SQL,/has_function_privilege\('edusentia_worker_runtime',p\.oid/);
  assert.match(code,/default_transaction_read_only=on/);
  // SQL privilege names are inside quoted literals, not SQL write operations.
  const sqlOutsideLiterals=STAGING_SCHEMA_SQL.replace(/\x27(?:\x27\x27|[^\x27])*\x27/g,"\x27\x27");
  assert.doesNotMatch(sqlOutsideLiterals,/\b(insert|update|delete|alter|create|drop|truncate)\b/i);
  assert.doesNotMatch(code,/console\.log\(.*adminUrl/);
  assert.doesNotMatch(code,/CLOUDFLARE_API_TOKEN|PAYSTACK_PROD_CODE_RELEASE_APPROVED/);
});
