import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {spawnSync} from "node:child_process";

const read=path=>fs.readFileSync(path,"utf8");
const audit=read(".github/workflows/production-multischool-onboarding-validation.yml");

test("production multi-school workflow is SELECT-only and cannot invoke provisioning script",()=>{
  assert.match(audit,/name: Production Multi-School Onboarding Read-only Audit/);
  assert.match(audit,/permissions:\s*\n\s+contents: read/);
  assert.match(audit,/default_transaction_read_only=on/);
  assert.match(audit,/ep-green-night-b5ctawee\.c-7\.us-east-2\.aws\.neon\.tech/);
  assert.match(audit,/api\.edusentia\.com\/api\/health/);
  assert.match(audit,/api\.edusentia\.com\/api\/platform\/license-renewals/);
  assert.match(audit,/count\(\*\) from platform\.tenant_control/);
  assert.match(audit,/count\(\*\) from platform\.registration_applicant_accounts/);
  assert.doesNotMatch(audit,/bash database\/production-multischool-onboarding-validation\.sh/);
  assert.doesNotMatch(audit,/create database|insert into|update platform|delete from|wrangler deploy|wrangler secret put/i);
  assert.doesNotMatch(audit,/PAYSTACK_LIVE_APPROVED:\s*true|BILLING_CHECKOUT_ENABLED:\s*true/i);
});

test("legacy integration script refuses missing explicit synthetic QA confirmation before SQL",()=>{
  const p=spawnSync("bash",["database/production-multischool-onboarding-validation.sh"],{
    encoding:"utf8",env:{...process.env,EDUSENTIA_SYNTHETIC_QA_CONFIRM:"",BOOTSTRAP_DATABASE_URL:""}
  });
  assert.notEqual(p.status,0);
  assert.match(p.stderr,/Refused: isolated synthetic QA confirmation/);
  assert.doesNotMatch(p.stderr,/password|postgresql:\/\//);
});

test("legacy integration script refuses production primary host before any database call",()=>{
  const p=spawnSync("bash",["database/production-multischool-onboarding-validation.sh"],{
    encoding:"utf8",env:{
      ...process.env,
      EDUSENTIA_SYNTHETIC_QA_CONFIRM:"I_CONFIRM_SYNTHETIC_QA_ONLY",
      BOOTSTRAP_DATABASE_URL:"postgresql://dummy:dummy@ep-green-night-b5ctawee.c-7.us-east-2.aws.neon.tech/edusentia?sslmode=require",
      EDUSENTIA_API_BASE:"https://edusentia-enterprise-neon-api-staging.edusentia-enterprise-neon.workers.dev"
    }
  });
  assert.notEqual(p.status,0);
  assert.match(p.stderr,/Refused: only dedicated synthetic QA Neon host/);
});

test("legacy integration script refuses production API even when synthetic QA database is selected",()=>{
  const p=spawnSync("bash",["database/production-multischool-onboarding-validation.sh"],{
    encoding:"utf8",env:{
      ...process.env,
      EDUSENTIA_SYNTHETIC_QA_CONFIRM:"I_CONFIRM_SYNTHETIC_QA_ONLY",
      BOOTSTRAP_DATABASE_URL:"postgresql://dummy:dummy@ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech/edusentia?sslmode=require",
      EDUSENTIA_API_BASE:"https://api.edusentia.com"
    }
  });
  assert.notEqual(p.status,0);
  assert.match(p.stderr,/Refused: synthetic onboarding requires the dedicated staging Worker/);
});

test("production applicant and paid gating remain disabled until verified external requirements",()=>{
  const wrangler=read("worker/wrangler.jsonc");
  assert.match(wrangler,/"SCHOOL_ACCESS_GATE_ENABLED": "false"/);
  assert.match(wrangler,/"BILLING_CHECKOUT_ENABLED": "false"/);
  assert.match(wrangler,/"PAYSTACK_MODE": "disabled"/);
  assert.match(wrangler,/"PAYSTACK_LIVE_APPROVED": "false"/);
  const applicant=read("worker/src/applicant-onboarding.ts");
  assert.match(applicant,/SCHOOL_APPLICANT_LOGIN_ENABLED==="true"/);
  assert.match(applicant,/SCHOOL_ACCESS_GATE_ENABLED!=="true"/);
  assert.match(applicant,/RESEND_API_KEY/);
  assert.match(applicant,/EMAIL_FROM/);
  const access=read("worker/src/school-access.ts");
  assert.match(access,/requires_paid_activation===true/);
  assert.match(access,/paid_activation_active!==true/);
});

test("launch checklist explicitly blocks unknown legal, recovery and commercial evidence",()=>{
  const doc=read("docs/MULTISCHOOL_LAUNCH_RELEASE_EVIDENCE_2026-12-05.md");
  for(const key of ["Ghana Data Protection Commission","Resend","Zoho","Paystack Live","off-site","restore","MFA","signed","NO-GO","synthetic","Nipe"])
    assert.ok(doc.includes(key),"Missing mandatory gate: "+key);
  assert.match(doc,/No new real-school data|No real-school records/i);
});
