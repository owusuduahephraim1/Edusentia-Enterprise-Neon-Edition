#!/usr/bin/env bash
set -euo pipefail
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BLUEPRINT="$DIR/blueprint-r40-v9"

has_migration() {
  psql "$TARGET_DATABASE_URL" -Atc "select 1 from app.schema_migrations where version='$1' limit 1" | grep -qx 1
}

mark_migration() {
  psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -c "insert into app.schema_migrations(version) values ('$1') on conflict do nothing;" >/dev/null
}

run_once() {
  local key="$1" file="$2"
  if has_migration "$key"; then
    echo "Operational compatibility $key already installed."
    return 0
  fi
  echo "Installing operational compatibility $key ..."
  psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
  mark_migration "$key"
}

run_reference_once() {
  local key="$1" file="$2" tmp
  if has_migration "$key"; then
    echo "Operational compatibility $key already installed."
    return 0
  fi
  tmp="$(mktemp)"
  # The blueprint SQL includes Supabase ACL roles (anon/authenticated/service_role).
  # Neon preserves the business schema/functions but applies its own Worker-only ACLs in 0049z.
  sed -E '/^[[:space:]]*(grant|revoke)[[:space:]].*(anon|authenticated|service_role)([ ,;]|$)/Id' "$file" > "$tmp"
  echo "Installing Neon-adapted blueprint compatibility $key ..."
  psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$tmp"
  rm -f "$tmp"
  mark_migration "$key"
}

reconcile_once_recorded() {
  local key="$1" file="$2"
  echo "Reconciling operational reference data $key ..."
  psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$file"
  mark_migration "$key"
}

run_once "0049a_operational_finance_reference" "$DIR/0049a_operational_finance_reference.sql"
run_reference_once "0049b_hr_staff_management" "$BLUEPRINT/hr_staff_management_v1.sql"
run_reference_once "0049c_hr_staff_hardening" "$BLUEPRINT/hr_staff_performance_and_sync_hardening_v1.sql"

run_reference_once "0049d_student_services_foundation" "$BLUEPRINT/student_services_foundation_v1.sql"
run_reference_once "0049e_admissions_management" "$BLUEPRINT/admissions_applicant_management_v1.sql"
run_reference_once "0049f_admissions_actions" "$BLUEPRINT/admissions_applicant_actions_v1.sql"
run_reference_once "0049g_admissions_enrollment_reversal" "$BLUEPRINT/admissions_enrollment_reversal_v1.sql"
run_reference_once "0049h_admissions_core_student_compat" "$BLUEPRINT/admissions_core_student_compatibility_v1.sql"

run_reference_once "0049i_discipline_welfare" "$BLUEPRINT/discipline_welfare_management_v1.sql"
run_reference_once "0049j_health_clinic" "$BLUEPRINT/health_clinic_management_v1.sql"
run_reference_once "0049k_communications" "$BLUEPRINT/communications_messaging_centre_v1.sql"
run_reference_once "0049l_hostel_boarding" "$BLUEPRINT/hostel_boarding_management_v1.sql"
run_reference_once "0049m_alumni" "$BLUEPRINT/alumni_graduate_management_v1.sql"

run_reference_once "0049n_student_services_directory" "$BLUEPRINT/student_services_common_directory_v1.sql"
run_reference_once "0049o_student_services_reference" "$BLUEPRINT/student_services_reference_data_v1.sql"
run_reference_once "0049p_student_services_hostel_bridge" "$BLUEPRINT/student_services_hostel_reference_bridge_v1.sql"
run_reference_once "0049q_student_services_resolution" "$BLUEPRINT/student_services_resolution_parameter_hardening_v1.sql"
run_reference_once "0049r_student_services_hardening" "$BLUEPRINT/student_services_security_performance_hardening_v1.sql"

run_reference_once "0049s_user_student_guardian_linkage" "$BLUEPRINT/user_access_student_guardian_linkage_v1.sql"
run_reference_once "0049t_student_portal" "$BLUEPRINT/student_portal_v1.sql"
run_reference_once "0049u_student_portal_report_attendance_fix" "$BLUEPRINT/student_portal_v2_report_attendance_fix.sql"

reconcile_once_recorded "0049v_live_plan_feature_parity" "$DIR/0049v_live_plan_feature_parity.sql"
reconcile_once_recorded "0049w_school_identity_logo_parity" "$DIR/0049w_school_identity_logo_parity.sql"
reconcile_once_recorded "0049x_class_scoped_student_admission_numbers" "$DIR/0049x_class_scoped_student_admission_numbers.sql"
reconcile_once_recorded "0049y_audit_permanent_reset" "$DIR/0049y_audit_permanent_reset.sql"
run_once "0049z_operational_runtime_grants" "$DIR/0049z_operational_runtime_grants.sql"
run_once "0051_r2_upload_metadata_api" "$DIR/0051_r2_upload_metadata_api.sql"
run_once "0052_school_logo_tenant_context_fix" "$DIR/0052_school_logo_tenant_context_fix.sql"
run_once "0053_blueprint_template_path_parity" "$DIR/0053_blueprint_template_path_parity.sql"
run_once "0054_shs_operational_parity" "$DIR/0054_shs_operational_parity.sql"
run_once "0055_teacher_photo_r2_authorization" "$DIR/0055_teacher_photo_r2_authorization.sql"
run_once "0056_teacher_photo_neon_context_fix" "$DIR/0056_teacher_photo_neon_context_fix.sql"
reconcile_once_recorded "0057_teacher_photo_reference_contract" "$DIR/0057_teacher_photo_reference_contract.sql"
reconcile_once_recorded "0058_reusable_student_admission_numbers" "$DIR/0058_reusable_student_admission_numbers.sql"
reconcile_once_recorded "0059_student_photo_r2_contract" "$DIR/0059_student_photo_r2_contract.sql"
reconcile_once_recorded "0060_principal_photo_r2_contract" "$DIR/0060_principal_photo_r2_contract.sql"
reconcile_once_recorded "0061_discovered_operational_parity_repairs" "$DIR/0061_discovered_operational_parity_repairs.sql"
reconcile_once_recorded "0062_user_directory_role_workspace_parity" "$DIR/0062_user_directory_role_workspace_parity.sql"
reconcile_once_recorded "0063_identity_user_bundle_runtime_grants" "$DIR/0063_identity_user_bundle_runtime_grants.sql"
reconcile_once_recorded "0064_neon_identity_admin_bridges" "$DIR/0064_neon_identity_admin_bridges.sql"
reconcile_once_recorded "0065_identity_membership_upsert_fix" "$DIR/0065_identity_membership_upsert_fix.sql"
reconcile_once_recorded "0066_generated_user_email_first_name_fix" "$DIR/0066_generated_user_email_first_name_fix.sql"
reconcile_once_recorded "0067_id_card_issue_runtime_prerequisites" "$DIR/0067_id_card_issue_runtime_prerequisites.sql"
reconcile_once_recorded "0068_commercial_plan_tiering" "$DIR/0068_commercial_plan_tiering.sql"
reconcile_once_recorded "0069_backup_schedule_restore_experience" "$DIR/0069_backup_schedule_restore_experience.sql"
reconcile_once_recorded "0070_backup_worker_batch_resilience" "$DIR/0070_backup_worker_batch_resilience.sql"
reconcile_once_recorded "0071_backup_r2_tenant_upsert_fix" "$DIR/0071_backup_r2_tenant_upsert_fix.sql"
reconcile_once_recorded "0072_grading_scale_interpretation_parity" "$DIR/0072_grading_scale_interpretation_parity.sql"
reconcile_once_recorded "0073_backup_interruption_recovery" "$DIR/0073_backup_interruption_recovery.sql"
reconcile_once_recorded "0074_backup_worker_bulk_object_recording" "$DIR/0074_backup_worker_bulk_object_recording.sql"
reconcile_once_recorded "0075_backup_bulk_object_ambiguity_fix" "$DIR/0075_backup_bulk_object_ambiguity_fix.sql"
reconcile_once_recorded "0076_required_password_bootstrap_enforcement" "$DIR/0076_required_password_bootstrap_enforcement.sql"
reconcile_once_recorded "0077_restore_worker_bridge" "$DIR/0077_restore_worker_bridge.sql"
reconcile_once_recorded "0078_required_password_enforcement_context" "$DIR/0078_required_password_enforcement_context.sql"
reconcile_once_recorded "0079_platform_capacity_public_students" "$DIR/0079_platform_capacity_public_students.sql"
reconcile_once_recorded "0080_shared_division_student_admission_numbers" "$DIR/0080_shared_division_student_admission_numbers.sql"
reconcile_once_recorded "0081_orphaned_principal_login_cleanup" "$DIR/0081_orphaned_principal_login_cleanup.sql"
reconcile_once_recorded "0082_orphaned_principal_role_cleanup" "$DIR/0082_orphaned_principal_role_cleanup.sql"
reconcile_once_recorded "0083_orphaned_principal_event_reference_cleanup" "$DIR/0083_orphaned_principal_event_reference_cleanup.sql"
reconcile_once_recorded "0084_class_teacher_student_edit_scope" "$DIR/0084_class_teacher_student_edit_scope.sql"
reconcile_once_recorded "0085_report_attendance_and_comment_approval" "$DIR/0085_report_attendance_and_comment_approval.sql"
reconcile_once_recorded "0086_weekly_attendance_school_closures" "$DIR/0086_weekly_attendance_school_closures.sql"
reconcile_once_recorded "0087_attendance_register_pdf_export" "$DIR/0087_attendance_register_pdf_export.sql"
reconcile_once_recorded "0089_teacher_planning_library" "$DIR/0089_teacher_planning_library.sql"
reconcile_once_recorded "0090_teacher_planning_library_api" "$DIR/0090_teacher_planning_library_api.sql"
reconcile_once_recorded "0091_teacher_library_resources_ai_archive" "$DIR/0091_teacher_library_resources_ai_archive.sql"
reconcile_once_recorded "0092_teacher_library_permanent_file_deletion" "$DIR/0092_teacher_library_permanent_file_deletion.sql"
reconcile_once_recorded "0093_teacher_template_removal_requests" "$DIR/0093_teacher_template_removal_requests.sql"
reconcile_once_recorded "0094_ghana_multilevel_shs" "$DIR/0094_ghana_multilevel_shs.sql"

# A new-school template deliberately has no app.tenants record until provisioning.
# Existing isolated schools MUST prove the one-school SQL boundary before either
# personal-history or CASS migration is applied. Fail closed on query errors.
GHANA_STAGE3_DATABASE="$(psql "$TARGET_DATABASE_URL" -XAt -v ON_ERROR_STOP=1 -c 'select current_database()')"
if [ "$GHANA_STAGE3_DATABASE" = "edusentia_tenant_template" ]; then
  echo "Ghana Stage 3: checking new-school template schema; tenant binding will be verified after provisioning."
else
  psql "$TARGET_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
    -f "$DIR/verify-ghana-stage3-before-readonly.sql" >/dev/null
fi

reconcile_once_recorded "0095_ghana_candidate_local_history" "$DIR/0095_ghana_candidate_local_history.sql"
reconcile_once_recorded "0096_ghana_cass_evidence_register" "$DIR/0096_ghana_cass_evidence_register.sql"
reconcile_once_recorded "0097_ghana_readiness_operational_metrics" "$DIR/0097_ghana_readiness_operational_metrics.sql"
reconcile_once_recorded "0098_teacher_library_schedule_and_deletion" "$DIR/0098_teacher_library_schedule_and_deletion.sql"
reconcile_once_recorded "0099_teacher_lesson_approved_historical_removal" "$DIR/0099_teacher_lesson_approved_historical_removal.sql"
run_once "0100_sba_scores_entry_foundation" "$DIR/0100_sba_scores_entry_foundation.sql"
run_once "0101_sba_csv_import" "$DIR/0101_sba_csv_import.sql"
run_once "0102_permanent_student_public_aliases" "$DIR/0102_permanent_student_public_aliases.sql"
run_once "0103_student_public_alias_backup_restore" "$DIR/0103_student_public_alias_backup_restore.sql"
run_once "0104_student_public_alias_release_integrity" "$DIR/0104_student_public_alias_release_integrity.sql"
reconcile_once_recorded "0105_optional_principal_report_approval" "$DIR/0105_optional_principal_report_approval.sql"
reconcile_once_recorded "0106_report_number_monotonic_sequence" "$DIR/0106_report_number_monotonic_sequence.sql"
run_once "0107_sba_existing_report_write_guard" "$DIR/0107_sba_existing_report_write_guard.sql"
# Universally enable the five-component school-approved rollout RPC and
# future-school default. Existing scored schools are never auto-converted.
run_once "0105_universal_five_component_sba" "$DIR/0105_universal_five_component_sba.sql"

# Explicit per-run authorization only; never enabled by a default tenant build.
# The function has no write path and is installed only after isolated PG17 QA.
# This also covers future school templates once the release owner approves it.
if [ "${SMART_REMINDERS_SCHEMA_RELEASE_APPROVED:-false}" = "true" ]; then
  run_once "0110_smart_reminder_preview" "$DIR/0110_smart_reminder_preview.sql"
else
  echo "Smart reminder schema skipped: protected release approval not present."
fi

# Separate owner-protected DML gate. Never authorize merely because the
# read-only smart reminder preview (0110) was approved or installed.
if [ "${SMART_PUSH_DEVICE_SCHEMA_RELEASE_APPROVED:-false}" = "true" ]; then
  if ! has_migration "0110_smart_reminder_preview"; then
    echo "::error::Smart push device enrollment requires read-only reminder schema 0110 first." >&2
    exit 1
  fi
  run_once "0111_smart_push_optin_devices" "$DIR/0111_smart_push_optin_devices.sql"
else
  echo "Smart push device schema skipped: protected release approval not present."
fi

# Independent, higher-risk Firebase HTTP v1 delivery queue. Never follows
# automatically from device-consent or reminder preview approvals.
if [ "${SMART_PUSH_DELIVERY_SCHEMA_RELEASE_APPROVED:-false}" = "true" ]; then
  if ! has_migration "0110_smart_reminder_preview" ||
     ! has_migration "0111_smart_push_optin_devices"; then
    echo "::error::Smart push delivery requires approved reminder and device schemas first." >&2
    exit 1
  fi
  run_once "0112_smart_push_fcm_dispatch" "$DIR/0112_smart_push_fcm_dispatch.sql"
else
  echo "Firebase push delivery schema skipped: separate owner approval not present."
fi

if [ "${SMART_REMINDER_DEADLINES_SCHEMA_RELEASE_APPROVED:-false}" = "true" ]; then
  if ! has_migration "0112_smart_push_fcm_dispatch"; then
    echo "::error::Deadline preview requires the approved delivery schema." >&2
    exit 1
  fi
  run_once "0113_smart_reminder_deadlines" "$DIR/0113_smart_reminder_deadlines.sql"
else
  echo "Academic deadline reminders skipped: separate owner approval not present."
fi

# Schema, row-level security and restricted grants are mandatory even for the
# empty template. Do not expose the Worker before the post-migration check.
psql "$TARGET_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
  -f "$DIR/verify-ghana-stage3-after-readonly.sql" >/dev/null
# Fail closed if Teacher Library tenant migrations, RLS or restricted RPC grants are incomplete.
psql "$TARGET_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$DIR/verify-teacher-library-readonly.sql" >/dev/null

test "$(psql "$TARGET_DATABASE_URL" -Atc "select count(distinct p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('edusentia_worker_runtime',p.oid,'EXECUTE') and (p.proname like 'finance_%' or p.proname like 'hr_%' or p.proname like 'student_services_%' or p.proname like 'admissions_%' or p.proname like 'discipline_%' or p.proname like 'welfare_%' or p.proname like 'health_%' or p.proname like 'communications_%' or p.proname like 'hostel_%' or p.proname like 'alumni_%' or p.proname in ('get_my_student_portal','get_my_student_portal_v2'))")" -ge 85

echo "Operational tenant parity compatibility installed."
