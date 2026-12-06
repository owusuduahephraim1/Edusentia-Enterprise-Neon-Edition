import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const installer=fs.readFileSync("database/tenant-template/install.sh","utf8");
const wrapper=fs.readFileSync("scripts/install-certified-qa-tenant-template.sh","utf8");

test("template installer creates new DB as migration owner before pgcrypto migration",()=>{
  const create=installer.indexOf('create database \\"$TEMPLATE_DB\\" owner edusentia_owner;');
  const first=installer.indexOf("database/migrations/0001_platform_and_context.sql");
  assert.ok(create>0&&first>create,"migration must follow database creation under edusentia_owner");
  assert.doesNotMatch(installer,/create database \\"\$TEMPLATE_DB\\" owner edusentia_runtime;/);
});

test("after certification, database ownership is transferred to provisioner",()=>{
  assert.match(installer,/template_owner\)" = "edusentia_owner"/);
  assert.match(installer,/owner to edusentia_provisioner;/);
  assert.match(installer,/test "\$\(template_owner\)" = "edusentia_provisioner"/);
});

test("failed installer cannot silently abandon unlocked template for older or newer owners",()=>{
  assert.match(installer,/trap relock_template EXIT/);
  assert.match(installer,/edusentia_provisioner\|edusentia_runtime/);
  assert.match(installer,/set role \$owner;/);
  assert.match(installer,/edusentia_owner\)/);
  assert.match(installer,/CRITICAL: tenant template could not be locked/);
  assert.doesNotMatch(installer,/set_template_connections false >\/dev\/null 2>&1 \|\| true/);
});

test("destructive recovery is not automatic, and protected wrapper still blocks existing template",()=>{
  assert.match(wrapper,/node scripts\/qa-tenant-template-preflight\.mjs --pre/);
  assert.match(wrapper,/QA_ONLY_INSTALL_EDUSENTIA_TENANT_TEMPLATE/);
  assert.match(wrapper,/bash database\/tenant-template\/install\.sh/);
  assert.match(wrapper,/Do not retry automatically/);
});
