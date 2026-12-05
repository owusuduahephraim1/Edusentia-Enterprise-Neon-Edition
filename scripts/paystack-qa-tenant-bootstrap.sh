#!/usr/bin/env bash
# Applies only the certified schema to a pre-created QA-only database.
# Nothing here connects to the production Neon project.
set -euo pipefail
: "${PAYSTACK_QA_OWNER_DATABASE_URL:?Configure protected QA owner connection}"
QA_HOST="ep-dark-band-bebb71rp.c-9.us-east-2.aws.neon.tech"
QA_DB="edusentia_qa_000001"
export QA_HOST QA_DB

node --input-type=module <<'NODE'
const url=new URL(process.env.PAYSTACK_QA_OWNER_DATABASE_URL);
if(!["postgres:","postgresql:"].includes(url.protocol)||
   url.hostname!==process.env.QA_HOST||url.pathname!=="/edusentia"||
   url.username!=="edusentia_owner"||!url.password||
   !["require","verify-full"].includes(url.searchParams.get("sslmode")))
  throw Error("Refusing non-QA, pooled, unauthenticated or non-SSL Neon URL");
console.log("Protected QA connection identity validated.");
NODE

command -v psql >/dev/null || { echo "psql is required"; exit 1; }
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select current_database()")" = "edusentia"
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select current_user")" = "edusentia_owner"
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select count(*) from app.schema_migrations")" = "31"
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select count(*) from app.tenants")" = "0"
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select count(*) from platform.admins")" = "0"
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select count(*) from platform.billing_orders")" = "0"
test "$(psql "$PAYSTACK_QA_OWNER_DATABASE_URL" -XAtc "select count(*) from pg_database where datname like 'edusentia_%' and datname <> 'edusentia_qa_000001'")" = "0"
QA_TENANT_URL="$(node --input-type=module -e '
const url=new URL(process.env.PAYSTACK_QA_OWNER_DATABASE_URL);
url.pathname="/"+process.env.QA_DB;
process.stdout.write(url.toString());
')"
echo "::add-mask::$QA_TENANT_URL"
export QA_TENANT_URL TARGET_DATABASE_URL="$QA_TENANT_URL"
test "$(psql "$QA_TENANT_URL" -XAtc "select current_database()")" = "$QA_DB"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from authn.users")" = "0"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from app.students")" = "0"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from app.schema_migrations where version='0016_mfa_login_challenges'")" = "1"

# Earlier certified stages were completed on the first attempt. Never replay
# the non-idempotent compatibility SQL once its last checkpoint is recorded.
COMPAT_ALREADY_INSTALLED="$(psql "$QA_TENANT_URL" -XAtc "select count(*) from app.schema_migrations where version='0048n_backup_maintenance_helpers'")"
if [ "$COMPAT_ALREADY_INSTALLED" = "0" ]; then
# The next block comes directly from the certified tenant-template/install.sh.
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/tenant-template/0020_tenant_runtime_parity.sql
bash database/reference-compat/install-core.sh
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0028_certified_compat_foundation.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0029_certified_users_access_identity.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0030_certified_academic_configuration.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0030b_certified_teacher_principal_records.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0031_certified_academic_configuration_rpc.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0032_certified_academic_calendar_context.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0033_certified_student_management_utilities.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0034_certified_student_management_hardening.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0035_certified_teacher_principal_hardening.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0036_certified_staff_runtime_guards.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0037_certified_academic_configuration_mutations.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0038_certified_teacher_principal_crud.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0039_certified_timetable_academic_alignment.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0040_certified_audit_trail_v1.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0041_certified_notification_publication_sync.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0041b_neon_notification_recipient_compat.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0042_certified_principal_academic_history_read.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0043_certified_report_governance_prerequisites.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0043b_certified_report_assignment_scope.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0044_certified_report_workflow_privacy_integrity.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0044b_certified_report_transition_helpers.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045_certified_report_pdf_integrity_r2.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045b_neon_report_view_compat.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045c_certified_operational_schema.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045d_certified_rpc_helper_closure.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0046_certified_reference_rpc_bulk.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0047_certified_identity_rpc_neon.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048_certified_provider_rpc_neon_r2.sql
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048b_certified_certificate_settings_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048c_certified_backup_settings_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048d_certified_system_health_telemetry_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048e_certified_system_health_notification_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048f_certified_backup_health_metadata_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048g_certified_operational_rls_enforcement.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048h_certified_release_identity.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048i_historical_provider_bridges.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048j_notification_worker_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048k_mfa_recovery_compat.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048l_backup_worker_api.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048m_restore_worker_helpers.sql
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048n_backup_maintenance_helpers.sql
fi

# Certified Stage 3 operations require exactly one school and the narrowly
# scoped audit RPC grant. This is an intentionally SYNTHETIC and QA-only school.
# No student, guardian, real administrator, or production record is imported.
psql "$QA_TENANT_URL" -X -v ON_ERROR_STOP=1 <<'QA_SQL'
begin;
do $qa_tenant_guard$
begin
  if (select count(*) from app.tenants
      where id<>'10000000-0000-4000-8000-000000000001'::uuid)>0 then
    raise exception 'Refusing non-synthetic tenants in Paystack QA database';
  end if;
  if (select count(*) from authn.users)>0 or
     (select count(*) from app.students)>0 then
    raise exception 'Refusing QA bootstrap containing identity or student data';
  end if;
end
$qa_tenant_guard$;
insert into app.tenants(id,code,name,status,institution_type,settings)
values (
  '10000000-0000-4000-8000-000000000001',
  'QA_EDUSENTIA_BILLING',
  'Edusentia Synthetic Billing QA School',
  'provisioning',
  'basic_jhs',
  '{"synthetic":true,"qa":true,"payment_collection":false}'::jsonb
)
on conflict (id) do nothing;
grant execute on function audit.record_auth_event(uuid,uuid,text,jsonb)
to edusentia_worker_runtime;
do $qa_tenant_postcheck$
begin
  if (select count(*) from app.tenants)<>1 or
     (select count(*) from app.tenants where code='QA_EDUSENTIA_BILLING'
        and settings->>'synthetic'='true')<>1 then
    raise exception 'QA school tenant isolation check failed';
  end if;
  if not has_function_privilege('edusentia_worker_runtime',
      'audit.record_auth_event(uuid,uuid,text,jsonb)','EXECUTE') then
    raise exception 'QA audit event permission missing';
  end if;
end
$qa_tenant_postcheck$;
commit;
QA_SQL

# Retains the normal Stage 3 single-school, privacy, RLS and audit checks.
TARGET_DATABASE_URL="$QA_TENANT_URL" bash database/reference-compat/install-operational-parity.sh
psql "$QA_TENANT_URL" -v ON_ERROR_STOP=1 -f database/tenant-template/runtime-role.sql

# A clean synthetic tenant may contain reference rows but cannot contain users.
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from authn.users")" = "0"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from app.students")" = "0"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from public.students")" = "0"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from public.profiles")" = "0"
test "$(psql "$QA_TENANT_URL" -XAtc "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_bootstrap_data'")" -ge 1
echo "Certified QA tenant schema installed; no school identities or learner records."
