import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const sql=read("database/reference-compat/0105_optional_principal_report_approval.sql");
const installer=read("database/reference-compat/install-operational-parity.sh");
const routes=read("worker/src/routes.ts");
const api=read("frontend/api-client.js");
const settings=read("frontend/parity-enterprise-workspaces.js");
const reports=read("frontend/parity-reports.js");
const pdf=read("frontend/official-report-card-template.js");

test("policy is isolated to the active school, defaults to optional and has a mandatory mode",()=>{
  assert.ok(sql.includes("t.settings->>'report_principal_approval_mode'"));
  assert.ok(sql.includes("t.id=app.current_tenant_id()"));
  assert.ok(sql.includes("),false)"));
  assert.ok(sql.includes("),'optional')='optional'"));
  assert.ok(sql.includes("not public.report_principal_approval_is_optional()"));
  assert.ok(sql.includes("public.is_assigned_class_teacher(public.report_class_id(target_report_id))"));
  assert.ok(installer.includes('reconcile_once_recorded "0105_optional_principal_report_approval"'));
});
test("direct publishing uses the same completeness and sensitive access checks as submitting",()=>{
  assert.ok(sql.includes("if target_status='submitted' or direct_publication then"));
  assert.ok(sql.includes("Class teacher comment must be reviewed and saved before submission"));
  assert.ok(sql.includes("All assigned subjects must be completed before submission"));
  assert.ok(sql.includes("Required assessment scores are incomplete"));
  assert.ok(sql.includes("perform public.require_sensitive_access();"));
  assert.ok(sql.includes("report_transition_deadline_allowed"));
  assert.ok(sql.includes("VERSION_CONFLICT"));
});
test("direct publication does not claim Principal approval, and both pathways retain audit and revision history",()=>{
  assert.ok(sql.includes("approval_method in ('principal_approved','teacher_direct')"));
  assert.ok(sql.includes("approval_method=excluded.approval_method"));
  assert.ok(sql.includes("approved_at=case when direct_publication then null"));
  assert.ok(sql.includes("approved_by=case when direct_publication then null"));
  assert.ok(sql.includes("report_workflow_events"));
  assert.ok(sql.includes("report_revisions"));
  assert.ok(sql.includes("Class Teacher direct publication (Principal approval optional)"));
  assert.ok(sql.includes("Report published directly by Class Teacher"));
  assert.ok(sql.includes("public.create_notification("));
});
test("individual and bulk actions permit direct publishing only for an assigned teacher and in optional mode",()=>{
  assert.ok(sql.includes("source_statuses := array['approved','draft','returned']"));
  assert.ok(sql.includes("public.is_assigned_class_teacher(target_class_id)"));
  assert.ok(reports.includes("Submit for Principal approval"));
  assert.ok(reports.includes("Publish directly (no approval)"));
  assert.ok(reports.includes("reportBulkSubmit"));
  assert.ok(reports.includes("could not be processed"));
});
test("only a school administrator with MFA can change approval policy, with an audit event",()=>{
  assert.ok(routes.includes('p==="/api/settings/report-publication"'));
  assert.ok(routes.includes('requireRole(ctx,["system_admin"])'));
  assert.ok(routes.includes("ctx.assuranceLevel<2"));
  assert.ok(routes.includes("report.publication_policy.updated"));
  assert.ok(api.includes("saveReportPublicationPolicy"));
  assert.ok(settings.includes("reportApprovalPolicyMode"));
  assert.ok(settings.includes("saveReportPublicationPolicy"));
});
test("school signatory is independent of publication authority in both renderers",()=>{
  for(const code of [pdf,read("frontend/canonical-report-card-v1.js")]){
    assert.ok(code.includes("Issued by "));
    assert.ok(code.includes("admin_direct"));
    assert.ok(code.includes("teacher_direct"));
    assert.ok(code.includes("principal?.full_name"));
    assert.ok(!code.includes("Digitally signed by the Principal"));
    assert.ok(!code.includes("finalized&&!direct"));
    assert.ok(code.includes("promotion.promotion_applied===true"));
  }
  assert.ok(pdf.includes("finalized&&principal?.signature_path"));
});
