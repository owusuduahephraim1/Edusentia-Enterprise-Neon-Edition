import type {Sql} from "./db";
import type {SessionContext} from "./types";

const allowed=/^finance_(?:portal_report_detail|portal_account_candidates|save_accounts_staff|deactivate_accounts_staff|session_capabilities|.*payroll.*|.*salary.*|save_teacher_loan)$/;
export function isStudentBilling(path:string){
  if(/^\/api\/(?:school-fees|fee-destinations|finance|compat\/finance-guardian-rpc)(?:\/|$)/.test(path))return true;
  const op=path.match(/^\/api\/compat\/rpc\/(finance_[a-z0-9_]+)$/)?.[1];
  return Boolean(op&&!allowed.test(op));
}

export async function financeSector(master:Sql,ctx:SessionContext,path:string){
  if(!isStudentBilling(path)&&!/^\/api\/(?:bootstrap$|public-funds$|ghana\/|compat\/rpc\/get_my_student_portal(?:_v2)?$)/.test(path))return null;
  const [row]=await master`select r.verified_ownership,r.requested_ownership
    from platform.tenant_control t left join platform.school_registrations r on t.registration_id=r.id
    where t.tenant_id=${ctx.tenantId}::uuid and t.database_name=${ctx.databaseName}`;
  if(!row||row.requested_ownership&&row.verified_ownership!==row.requested_ownership)
    throw Object.assign(Error("School ownership verification unavailable"),{code:"ownership_pending",status:403});
  return row.verified_ownership||null;
}
