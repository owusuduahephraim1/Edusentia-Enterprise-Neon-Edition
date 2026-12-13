import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {normalizeControlDatabaseUrl} from "../scripts/report-approval-neon-control-url.mjs";

const source="postgresql://edusentia_runtime:highly%40encoded%2Fsecret@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
const script=readFileSync(new URL("../scripts/report-approval-production-tenant-migration.sh",import.meta.url),"utf8");

test("valid default Neon database credential is normalized to the edusentia control DB",()=>{
  const result=new URL(normalizeControlDatabaseUrl(source));
  const input=new URL(source);
  assert.equal(result.pathname,"/edusentia");
  assert.equal(result.hostname,input.hostname);
  assert.equal(result.username,input.username);
  assert.equal(result.password,input.password);
  assert.equal(result.search,input.search);
});

test("existing approved direct control URL remains unchanged",()=>{
  const direct=source.replace("/neondb?","/edusentia?");
  assert.equal(normalizeControlDatabaseUrl(direct),direct);
});

test("postgres scheme and other standard Neon default DB names are accepted without changing endpoint",()=>{
  const raw="postgres://edusentia_runtime:pass123@ep-existing.aws.neon.tech/postgres?sslmode=require";
  const parsed=new URL(normalizeControlDatabaseUrl(raw));
  assert.equal(parsed.protocol,"postgres:");
  assert.equal(parsed.pathname,"/edusentia");
  assert.equal(parsed.hostname,"ep-existing.aws.neon.tech");
  assert.equal(parsed.searchParams.get("sslmode"),"require");
});

test("password or endpoint is never included in validation errors",()=>{
  const invalid=[
    "",
    "not a PostgreSQL URL",
    "https://edusentia_runtime:myhighlysecretpassword@ep-test.aws.neon.tech/neondb",
    "postgresql://edusentia_runtime:myhighlysecretpassword@ep-test-pooler.aws.neon.tech/neondb",
    "postgresql://edusentia_runtime@ep-test.aws.neon.tech/neondb",
    "postgresql://edusentia_runtime:myhighlysecretpassword@ep-test.aws.neon.tech/neondb#fragment"
  ];
  for(const url of invalid){
    assert.throws(()=>normalizeControlDatabaseUrl(url),err=>
      /^REPORT_APPROVAL_DATABASE_URL_[A-Z_]+$/.test(String(err?.message||"")) &&
      !String(err?.message).includes("myhighlysecretpassword"));
  }
});

test("production audit calls the normalizer and verifies database identity before tenant discovery",()=>{
  const normalize=script.indexOf('node source/scripts/report-approval-neon-control-url.mjs');
  const dbCheck=script.indexOf('select current_database()');
  const roleCheck=script.indexOf('select current_user');
  const tenants=script.indexOf('mapfile -t TENANTS');
  assert.ok(normalize>0 && dbCheck>normalize && roleCheck>normalize && tenants>dbCheck);
  assert.ok(script.includes('echo "::add-mask::$BOOTSTRAP_DATABASE_URL"'));
  assert.ok(script.includes("PGOPTIONS='-c default_transaction_read_only=on'"));
  assert.ok(script.includes('if [ "$mode" = apply ]; then'));
});

test("CLI never prints connection string or credentials in error output",()=>{
  const attempted=spawnSync(process.execPath,[new URL("../scripts/report-approval-neon-control-url.mjs",import.meta.url).pathname],{
    encoding:"utf8",
    env:{...process.env,BOOTSTRAP_DATABASE_URL:"postgresql://edusentia_runtime:extremelysecret@ep-test-pooler.aws.neon.tech/neondb"}
  });
  assert.notEqual(attempted.status,0);
  assert.equal(attempted.stdout,"");
  assert.match(attempted.stderr,/REPORT_APPROVAL_DATABASE_URL_DIRECT_NEON_ENDPOINT_REQUIRED/);
  assert.doesNotMatch(attempted.stderr,/extremelysecret|ep-test-pooler/);
});

test("CLI derives a usable direct control URL without changing TLS and Neon host",()=>{
  const output=execFileSync(process.execPath,[new URL("../scripts/report-approval-neon-control-url.mjs",import.meta.url).pathname],{
    env:{...process.env,BOOTSTRAP_DATABASE_URL:source},encoding:"utf8"
  });
  assert.equal(output,normalizeControlDatabaseUrl(source));
});
