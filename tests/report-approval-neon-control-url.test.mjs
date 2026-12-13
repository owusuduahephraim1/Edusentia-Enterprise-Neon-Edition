import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync,spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {normalizeControlDatabaseUrl} from "../scripts/report-approval-neon-control-url.mjs";

const source="postgresql://edusentia_runtime:highly%40encoded%2Fsecret@ep-example123.c-9.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require";
const script=readFileSync(new URL("../scripts/report-approval-production-tenant-migration.sh",import.meta.url),"utf8");
const normalizer=readFileSync(new URL("../scripts/report-approval-neon-control-url.mjs",import.meta.url),"utf8");

test("normalizes an approved direct Neon credential to the production control database",()=>{
  const result=new URL(normalizeControlDatabaseUrl(source));
  const input=new URL(source);
  assert.equal(result.pathname,"/edusentia");
  assert.equal(result.hostname,input.hostname);
  assert.equal(result.username,input.username);
  assert.equal(result.password,input.password);
  assert.equal(result.search,input.search);
});

test("the production GitHub pooled Neon secret converts only host suffix and database path",()=>{
  const pooled=source.replace("ep-example123.","ep-example123-pooler.");
  const actual=new URL(normalizeControlDatabaseUrl(pooled));
  const expected=new URL(source);
  expected.pathname="/edusentia";
  assert.equal(actual.toString(),expected.toString());
  assert.equal(actual.hostname,"ep-example123.c-9.us-east-2.aws.neon.tech");
  assert.equal(actual.password,expected.password);
  assert.equal(actual.searchParams.get("channel_binding"),"require");
  assert.equal(actual.searchParams.get("sslmode"),"require");
});

test("direct control URL remains unchanged",()=>{
  const direct=source.replace("/neondb?","/edusentia?");
  assert.equal(normalizeControlDatabaseUrl(direct),direct);
});

test("standard Neon hostname without region cell and postgres scheme is supported",()=>{
  const raw="postgres://edusentia_runtime:pass123@ep-existing.us-east-2.aws.neon.tech/postgres?sslmode=require";
  const parsed=new URL(normalizeControlDatabaseUrl(raw));
  assert.equal(parsed.protocol,"postgres:");
  assert.equal(parsed.pathname,"/edusentia");
  assert.equal(parsed.hostname,"ep-existing.us-east-2.aws.neon.tech");
  assert.equal(parsed.searchParams.get("sslmode"),"require");
});

test("Neon production target policies are reused, never duplicated or bypassed",()=>{
  assert.ok(normalizer.includes('import {productionNeonDatabaseUrl}'));
  assert.ok(normalizer.includes('productionNeonDatabaseUrl(connectionString,"edusentia")'));
  assert.ok(script.includes('PRODUCTION_BRANCH_ID="br-billowing-sun-b5jctvmk"'));
  assert.ok(script.includes("current_setting('neon.branch_id',true)"));
  assert.ok(script.includes("current_setting('neon.compute_mode',true)"));
  assert.ok(script.includes('attest_production_branch "$BOOTSTRAP_DATABASE_URL" edusentia'));
  assert.ok(script.includes('attest_production_branch "$url" "$expected"'));
});

test("rejects malformed, incorrect-role, unsafe TLS and unrelated database hosts",()=>{
  const invalid=[
    "",
    "not a PostgreSQL URL",
    "https://edusentia_runtime:myhighlysecretpassword@ep-test.aws.neon.tech/neondb",
    "postgresql://edusentia_runtime@ep-test.aws.neon.tech/neondb",
    "postgresql://edusentia_owner:myhighlysecretpassword@ep-test.aws.neon.tech/neondb",
    "postgresql://edusentia_runtime:myhighlysecretpassword@ep-test.aws.neon.tech/neondb?sslmode=disable",
    "postgresql://edusentia_runtime:myhighlysecretpassword@some-external-host.example/neondb",
    "postgresql://edusentia_runtime:myhighlysecretpassword@ep-test.aws.neon.tech/neondb#fragment"
  ];
  for(const url of invalid){
    assert.throws(()=>normalizeControlDatabaseUrl(url),err=>
      /^REPORT_APPROVAL_DATABASE_URL_[A-Z_]+$/.test(String(err?.message||"")) &&
      !String(err?.message).includes("myhighlysecretpassword"));
  }
});

test("read-only metadata attests live branch before tenant discovery or any write",()=>{
  const normalize=script.indexOf('node source/scripts/report-approval-neon-control-url.mjs');
  const branchCheck=script.indexOf('attest_production_branch "$BOOTSTRAP_DATABASE_URL" edusentia');
  const tenants=script.indexOf('mapfile -t TENANTS');
  const apply=script.indexOf('apply_one(){');
  assert.ok(normalize>0&&branchCheck>normalize&&tenants>branchCheck&&apply>tenants);
  assert.ok(script.includes('echo "::add-mask::$BOOTSTRAP_DATABASE_URL"'));
  assert.ok(script.includes("PGOPTIONS='-c default_transaction_read_only=on'"));
  assert.ok(script.includes('if [ "$mode" = apply ]; then'));
});

test("CLI never prints connection string or credentials for invalid hosts",()=>{
  const executable=new URL("../scripts/report-approval-neon-control-url.mjs",import.meta.url).pathname;
  const attempted=spawnSync(process.execPath,[executable],{
    encoding:"utf8",env:{...process.env,BOOTSTRAP_DATABASE_URL:"postgresql://edusentia_runtime:extremelysecret@unsafe-pooler.example/neondb"}
  });
  assert.notEqual(attempted.status,0);
  assert.equal(attempted.stdout,"");
  assert.match(attempted.stderr,/REPORT_APPROVAL_DATABASE_URL_INVALID_PRODUCTION_NEON_CREDENTIAL/);
  assert.doesNotMatch(attempted.stderr,/extremelysecret|unsafe-pooler/);
});

test("CLI derives direct Neon connection from pooled input without changing secrets or TLS",()=>{
  const executable=new URL("../scripts/report-approval-neon-control-url.mjs",import.meta.url).pathname;
  const pooled=source.replace("ep-example123.","ep-example123-pooler.");
  const output=execFileSync(process.execPath,[executable],{
    env:{...process.env,BOOTSTRAP_DATABASE_URL:pooled},encoding:"utf8"
  });
  assert.equal(output,normalizeControlDatabaseUrl(pooled));
  assert.ok(!new URL(output).hostname.includes("-pooler"));
});
