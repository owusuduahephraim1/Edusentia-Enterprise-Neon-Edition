#!/usr/bin/env bash
set -euo pipefail

: "${BOOTSTRAP_DATABASE_URL:?BOOTSTRAP_DATABASE_URL is required}"
TEMPLATE_DB="${TENANT_TEMPLATE_DATABASE:-edusentia_tenant_template}"

case "$TEMPLATE_DB" in
  edusentia_[a-z0-9_]*) ;;
  *) echo "Unsafe tenant template database name"; exit 1 ;;
esac

MASTER_URL="$BOOTSTRAP_DATABASE_URL"
TEMPLATE_URL="$(BOOTSTRAP_DATABASE_URL="$BOOTSTRAP_DATABASE_URL" TEMPLATE_DB="$TEMPLATE_DB" node --input-type=module -e 'const u=new URL(process.env.BOOTSTRAP_DATABASE_URL);u.pathname="/"+process.env.TEMPLATE_DB;process.stdout.write(u.toString())')"
echo "::add-mask::$TEMPLATE_URL"
TARGET_DATABASE_URL="$TEMPLATE_URL"
export TARGET_DATABASE_URL

template_exists() {
  psql "$MASTER_URL" -Atc "select 1 from pg_database where datname='$TEMPLATE_DB'" | grep -qx 1
}

template_owner() {
  psql "$MASTER_URL" -Atc "select pg_get_userbyid(datdba) from pg_database where datname='$TEMPLATE_DB'"
}

set_template_connections() {
  local value="$1"
  template_exists || return 0
  local owner
  owner="$(template_owner)"
  case "$owner" in
    edusentia_provisioner|edusentia_runtime)
      # The QA maintenance login can SET ROLE but does not inherit role ownership rights.
      psql "$MASTER_URL" -v ON_ERROR_STOP=1 -c "set role $owner;" -c "alter database \"$TEMPLATE_DB\" with allow_connections $value;"
      ;;
    edusentia_owner)
      psql "$MASTER_URL" -v ON_ERROR_STOP=1 -c "alter database \"$TEMPLATE_DB\" with allow_connections $value;"
      ;;
    *)
      echo "Unexpected tenant-template owner; refusing to change connection policy." >&2
      return 1
      ;;
  esac
}

relock_template() {
  # Never silently abandon a failed installation with an unlocked partial template.
  if ! set_template_connections false >/dev/null; then
    echo "CRITICAL: tenant template could not be locked. Stop provisioning and inspect QA-only database state." >&2
    return 1
  fi
}
trap relock_template EXIT

set_template_connections true
psql "$MASTER_URL" -v ON_ERROR_STOP=1 -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='$TEMPLATE_DB' and pid<>pg_backend_pid();" >/dev/null 2>&1 || true

if ! template_exists; then
  # Subsequent migrations run as edusentia_owner and require CREATE to install pgcrypto.
  # Transfer database ownership to edusentia_provisioner only after certification.
  psql "$MASTER_URL" -v ON_ERROR_STOP=1 -c "create database \"$TEMPLATE_DB\" owner edusentia_owner;"
  for migration in     database/migrations/0001_platform_and_context.sql     database/migrations/0002_identity_auth.sql     database/migrations/0003_school_people.sql     database/migrations/0004_academics_reporting.sql     database/migrations/0005_finance_hr_admissions.sql     database/migrations/0006_audit_storage_security.sql     database/migrations/0007_rls_and_runtime_grants.sql     database/migrations/0008_bootstrap_and_retention.sql     database/migrations/0009_academic_models.sql     database/migrations/0010_student_services.sql     database/migrations/0011_finance_enterprise.sql     database/migrations/0012_documents_and_identity.sql     database/migrations/0013_operations_compliance.sql     database/migrations/0014_bootstrap_auth_hardening.sql     database/migrations/0016_mfa_login_challenges.sql
  do
    psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f "$migration"
  done
fi

psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/tenant-template/0020_tenant_runtime_parity.sql
bash database/reference-compat/install-core.sh
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0028_certified_compat_foundation.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0029_certified_users_access_identity.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0030_certified_academic_configuration.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0030b_certified_teacher_principal_records.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0031_certified_academic_configuration_rpc.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0032_certified_academic_calendar_context.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0033_certified_student_management_utilities.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0034_certified_student_management_hardening.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0035_certified_teacher_principal_hardening.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0036_certified_staff_runtime_guards.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0037_certified_academic_configuration_mutations.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0038_certified_teacher_principal_crud.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0039_certified_timetable_academic_alignment.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0040_certified_audit_trail_v1.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0041_certified_notification_publication_sync.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0041b_neon_notification_recipient_compat.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0042_certified_principal_academic_history_read.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0043_certified_report_governance_prerequisites.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0043b_certified_report_assignment_scope.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0044_certified_report_workflow_privacy_integrity.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0044b_certified_report_transition_helpers.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045_certified_report_pdf_integrity_r2.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045b_neon_report_view_compat.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045c_certified_operational_schema.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0045d_certified_rpc_helper_closure.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0046_certified_reference_rpc_bulk.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0047_certified_identity_rpc_neon.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048_certified_provider_rpc_neon_r2.sql
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/reference-compat/0048b_certified_certificate_settings_compat.sql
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
TARGET_DATABASE_URL="$TEMPLATE_URL" bash database/reference-compat/install-operational-parity.sh
psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -f database/tenant-template/runtime-role.sql

tenant_runtime_schema="$(psql "$TEMPLATE_URL" -Atc "select schema_version from app.release_identity where edition='Edusentia Enterprise Neon Tenant Runtime' limit 1")"
compat_schema="$(psql "$TEMPLATE_URL" -Atc "select schema_version from app.release_identity where edition='Edusentia Enterprise Neon Edition' limit 1")"
compat_version="$(psql "$TEMPLATE_URL" -Atc "select version from app.release_identity where edition='Edusentia Enterprise Neon Edition' limit 1")"
bootstrap_count="$(psql "$TEMPLATE_URL" -Atc "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='get_bootstrap_data'")"
worker_rpc_count="$(psql "$TEMPLATE_URL" -Atc "select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('edusentia_worker_runtime',p.oid,'EXECUTE')")"
plan_tiering_count="$(psql "$TEMPLATE_URL" -Atc "select count(*) from platform.license_plans p where
  (p.code='starter' and p.feature_flags='{\"payroll\":false,\"id_cards\":false,\"analytics\":true,\"timetable\":true,\"assessment\":true,\"attendance\":true,\"governance\":true,\"certificates\":false,\"core_records\":true,\"finance_fees\":true,\"integrations\":false,\"report_cards\":true,\"bulk_workflow\":false,\"manual_backup\":true,\"notifications\":true,\"staff_id_cards\":false,\"custom_branding\":false,\"finance_exports\":false,\"financial_holds\":false,\"academic_history\":true,\"priority_support\":false,\"scheduled_backup\":false,\"payroll_statutory\":false,\"school_prospectus\":false,\"advanced_analytics\":false,\"finance_statements\":true,\"uploaded_templates\":false}'::jsonb)
  or
  (p.code='professional' and p.feature_flags='{\"payroll\":false,\"id_cards\":true,\"analytics\":true,\"timetable\":true,\"assessment\":true,\"attendance\":true,\"governance\":true,\"certificates\":true,\"core_records\":true,\"finance_fees\":true,\"integrations\":false,\"report_cards\":true,\"bulk_workflow\":true,\"manual_backup\":true,\"notifications\":true,\"staff_id_cards\":true,\"custom_branding\":false,\"finance_exports\":true,\"financial_holds\":true,\"academic_history\":true,\"priority_support\":true,\"scheduled_backup\":true,\"payroll_statutory\":false,\"school_prospectus\":true,\"advanced_analytics\":false,\"finance_statements\":true,\"uploaded_templates\":true}'::jsonb)
  or
  (p.code='enterprise' and p.feature_flags='{\"payroll\":true,\"id_cards\":true,\"analytics\":true,\"timetable\":true,\"assessment\":true,\"attendance\":true,\"governance\":true,\"certificates\":true,\"core_records\":true,\"finance_fees\":true,\"integrations\":false,\"report_cards\":true,\"bulk_workflow\":true,\"manual_backup\":true,\"notifications\":true,\"staff_id_cards\":true,\"custom_branding\":true,\"finance_exports\":true,\"financial_holds\":true,\"academic_history\":true,\"priority_support\":true,\"scheduled_backup\":true,\"payroll_statutory\":true,\"school_prospectus\":true,\"advanced_analytics\":false,\"finance_statements\":true,\"uploaded_templates\":true}'::jsonb)")"
runtime_acl_ok="$(psql "$TEMPLATE_URL" -Atc "select has_table_privilege('edusentia_worker_runtime','app.students','select') and has_function_privilege('edusentia_worker_runtime','authn.lookup_login(text,text)','execute')")"

admission_reuse_ok="$(psql "$TEMPLATE_URL" -Atc "select not exists(select 1 from pg_constraint where conrelid='public.students'::regclass and conname='students_admission_no_key') and to_regclass('public.students_admission_no_ci_idx') is not null and position('s.deleted_at is null' in pg_get_functiondef('public.next_student_identifier_for_prefix(text)'::regprocedure))>0")"

student_photo_contract_ok="$(psql "$TEMPLATE_URL" -Atc "select has_function_privilege('edusentia_worker_runtime','public.neon_authorize_student_photo_upload(uuid)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_student_photo_descriptor(uuid)','execute') and position('student-photos/' in pg_get_functiondef('public.set_student_photo(uuid,text,timestamptz)'::regprocedure))>0 and position('storage.object_metadata' in pg_get_functiondef('public.set_student_photo(uuid,text,timestamptz)'::regprocedure))>0")"

principal_photo_contract_ok="$(psql "$TEMPLATE_URL" -Atc "select has_function_privilege('edusentia_worker_runtime','public.neon_authorize_headteacher_photo_upload(uuid)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_headteacher_photo_descriptor(uuid)','execute') and position('app.current_user_id()' in pg_get_functiondef('public.set_headteacher_photo(uuid,text,timestamptz)'::regprocedure))>0 and position('staff-photos/' in pg_get_functiondef('public.set_headteacher_photo(uuid,text,timestamptz)'::regprocedure))>0 and position('storage.object_metadata' in pg_get_functiondef('public.set_headteacher_photo(uuid,text,timestamptz)'::regprocedure))>0")"

operational_repairs_ok="$(psql "$TEMPLATE_URL" -Atc "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='student_reports' and column_name='archived_status') and has_function_privilege('edusentia_worker_runtime','public.neon_guardian_account_records()','execute') and position('public.neon_cron_jobs_snapshot()' in pg_get_functiondef('public.operations_dashboard(uuid)'::regprocedure))>0")"

user_workspace_parity_ok="$(psql "$TEMPLATE_URL" -Atc "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='students' and column_name='profile_id') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='must_change_password') and to_regclass('public.students_profile_id_uidx') is not null and has_function_privilege('edusentia_worker_runtime','public.list_profiles_with_access()','execute') and has_function_privilege('edusentia_worker_runtime','public.admin_validate_user_bundle(uuid,jsonb,boolean)','execute') and has_function_privilege('edusentia_worker_runtime','public.admin_apply_user_bundle(uuid,jsonb)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_identity_create_auth_user(uuid,uuid,uuid,text,text,text,boolean,text,boolean,boolean,text,text,text)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_identity_update_auth_user(uuid,uuid,uuid,text,text,text,boolean,text,boolean,boolean)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_identity_link_guardian(uuid,uuid,uuid)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_identity_reset_password(uuid,uuid,uuid,text,text,text,boolean)','execute') and has_function_privilege('edusentia_worker_runtime','public.neon_identity_delete_auth_user(uuid,uuid,uuid,text)','execute') and exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typname='app_role' and e.enumlabel='accountant') and exists(select 1 from pg_enum e join pg_type t on t.oid=e.enumtypid join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' and t.typname='app_role' and e.enumlabel='student') and position('on conflict on constraint tenant_memberships_pkey' in lower(pg_get_functiondef('public.neon_identity_create_auth_user(uuid,uuid,uuid,text,text,text,boolean,text,boolean,boolean,text,text,text)'::regprocedure)))>0 and position('''teacher_records''' in pg_get_functiondef('public.list_profiles_with_access()'::regprocedure))>0 and position('''headteacher_records''' in pg_get_functiondef('public.list_profiles_with_access()'::regprocedure))>0 and position('''accountant_records''' in pg_get_functiondef('public.list_profiles_with_access()'::regprocedure))>0 and position('''student_records''' in pg_get_functiondef('public.list_profiles_with_access()'::regprocedure))>0 and position('authn.users' in pg_get_functiondef('public.list_profiles_with_access()'::regprocedure))>0 and exists(select 1 from pg_policies where schemaname='public' and tablename='teachers' and policyname='neon_certified_runtime_owner' and 'edusentia_runtime'=any(roles)) and exists(select 1 from pg_policies where schemaname='public' and tablename='headteachers' and policyname='neon_certified_runtime_owner' and 'edusentia_runtime'=any(roles))")"

backup_schedule_ok="$(psql "$TEMPLATE_URL" -Atc "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='school_settings' and column_name='backup_schedule_mode') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='backup_exports' and column_name='trigger_mode') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='backup_exports' and column_name='heartbeat_at') and has_function_privilege('edusentia_worker_runtime','public.backup_worker_schedule_policy()','execute') and has_function_privilege('edusentia_worker_runtime','public.backup_worker_set_schedule_policy(text,uuid)','execute') and has_function_privilege('edusentia_worker_runtime','public.backup_worker_read_batch(uuid,jsonb)','execute')")"
grading_scale_contract_ok="$(psql "$TEMPLATE_URL" -Atc "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='grading_scales' and column_name='interpretation' and is_nullable='NO') and position('interpretation' in pg_get_functiondef('public.save_grading_scale(jsonb)'::regprocedure))>0")"

# Assert the permanent public student identity contract while the template is
# connected, before it is locked for new-school cloning. The Worker may not
# serve alias-aware student endpoints unless both additive migrations, the
# immutable allocator, restricted RPCs and the encrypted-backup allowlists
# are present in the actual template. No school/student data is read or changed.
student_public_alias_contract_ok="$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 <<'SQL'
SELECT
  (SELECT count(*)=1 FROM app.schema_migrations WHERE version='0102_permanent_student_public_aliases')
  AND (SELECT count(*)=1 FROM app.schema_migrations WHERE version='0103_student_public_alias_backup_restore')
  AND (SELECT count(*)=1 FROM app.schema_migrations WHERE version='0104_student_public_alias_release_integrity')
  AND has_function_privilege('edusentia_runtime',
    'app.verify_student_public_alias_release_integrity(text,text)','EXECUTE')
  AND NOT has_function_privilege('edusentia_worker_runtime',
    'app.verify_student_public_alias_release_integrity(text,text)','EXECUTE')
  AND NOT has_table_privilege('edusentia_worker_runtime',
    'public.student_public_aliases','SELECT')
  AND to_regclass('public.student_public_aliases') IS NOT NULL
  AND to_regclass('public.student_public_alias_sequences') IS NOT NULL
  AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public'
    AND table_name='school_settings' AND column_name='public_school_code')
  AND (SELECT count(*)=1 FROM pg_trigger WHERE tgrelid='public.enrollments'::regclass
    AND tgname='allocate_student_public_alias_on_enrollment' AND NOT tgisinternal)
  AND (SELECT count(*)=1 FROM pg_trigger WHERE tgrelid='public.student_public_aliases'::regclass
    AND tgname='student_public_alias_immutable' AND NOT tgisinternal)
  AND (SELECT count(*)=1 FROM pg_trigger WHERE tgrelid='public.school_settings'::regclass
    AND tgname='student_public_school_code_immutable' AND NOT tgisinternal)
  AND has_schema_privilege('edusentia_worker_runtime','app','USAGE')
  AND has_function_privilege('edusentia_worker_runtime',
    'app.configure_student_public_school_code(text,text)','EXECUTE')
  AND has_function_privilege('edusentia_worker_runtime',
    'public.search_students_public_v1(text,uuid,public.student_status,text,integer,integer)','EXECUTE')
  AND has_function_privilege('edusentia_worker_runtime',
    'public.get_student_record_public_v1(uuid)','EXECUTE')
  AND has_function_privilege('edusentia_worker_runtime',
    'public.school_restore_apply_student_public_alias_table(uuid,text,jsonb)','EXECUTE')
  AND NOT has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','INSERT')
  AND NOT has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','UPDATE')
  AND NOT has_table_privilege('edusentia_worker_runtime','public.student_public_aliases','DELETE')
  AND position('student_public_aliases' IN
    pg_get_functiondef('public.backup_worker_read_batch(uuid,jsonb)'::regprocedure))>0
  AND position('student_public_alias_sequences' IN
    pg_get_functiondef('public.backup_worker_read_batch(uuid,jsonb)'::regprocedure))>0
  AND position('student_public_aliases' IN
    pg_get_functiondef('public.backup_worker_read_table(text,integer,integer)'::regprocedure))>0
  AND position('student_public_alias_sequences' IN
    pg_get_functiondef('public.backup_worker_read_table(text,integer,integer)'::regprocedure))>0;
SQL
)"


echo "Tenant template validation: runtime_schema=$tenant_runtime_schema compat_schema=$compat_schema compat_version=$compat_version bootstrap_count=$bootstrap_count worker_rpc_count=$worker_rpc_count plan_tiering_count=$plan_tiering_count runtime_acl_ok=$runtime_acl_ok admission_reuse_ok=$admission_reuse_ok student_photo_contract_ok=$student_photo_contract_ok principal_photo_contract_ok=$principal_photo_contract_ok operational_repairs_ok=$operational_repairs_ok user_workspace_parity_ok=$user_workspace_parity_ok backup_schedule_ok=$backup_schedule_ok grading_scale_contract_ok=$grading_scale_contract_ok"

test "$tenant_runtime_schema" = "0020"
test "$compat_schema" = "0048"
test "$compat_version" = "neon-v1.0.0-r42"
test "$bootstrap_count" -ge 1
test "$worker_rpc_count" -ge 258
test "$plan_tiering_count" = "3"
test "$runtime_acl_ok" = "t"
test "$admission_reuse_ok" = "t"
test "$student_photo_contract_ok" = "t"
test "$principal_photo_contract_ok" = "t"
test "$operational_repairs_ok" = "t"
test "$user_workspace_parity_ok" = "t"
test "$backup_schedule_ok" = "t"
test "$grading_scale_contract_ok" = "t"
echo "Student public aliases template read-only certification: $student_public_alias_contract_ok"
test "$student_public_alias_contract_ok" = "t"

if [ "$(template_owner)" = "edusentia_runtime" ] || [ "$(template_owner)" = "edusentia_owner" ]; then
  psql "$MASTER_URL" -v ON_ERROR_STOP=1 -c "alter database \"$TEMPLATE_DB\" owner to edusentia_provisioner;"
fi
test "$(template_owner)" = "edusentia_provisioner"

psql "$TEMPLATE_URL" -v ON_ERROR_STOP=1 -c "set role edusentia_provisioner;" -c "grant usage,create on schema public to edusentia_runtime;"
psql "$MASTER_URL" -v ON_ERROR_STOP=1 <<SQL
set role edusentia_provisioner;
revoke connect on database "$TEMPLATE_DB" from public;
grant connect on database "$TEMPLATE_DB" to edusentia_runtime;
grant connect on database "$TEMPLATE_DB" to edusentia_worker_runtime;
grant connect on database "$TEMPLATE_DB" to edusentia_provisioner;
alter database "$TEMPLATE_DB" with allow_connections false;
SQL
trap - EXIT

echo "Tenant template $TEMPLATE_DB is installed and locked."
