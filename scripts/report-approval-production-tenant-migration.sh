#!/usr/bin/env bash
# Narrow owner-protected migration. No school, learner, finance, license or billing records are updated.
set -euo pipefail
: "${BOOTSTRAP_DATABASE_URL:?Protected production Neon runtime URL required}"
mode="${1:-}"
case "$mode" in audit|apply) ;; *) echo "::error::Use audit or apply"; exit 1;; esac
test "${GITHUB_REPOSITORY:-}" = owusuduahephraim1/Edusentia-Enterprise-Neon-Edition
test "${GITHUB_ACTOR:-}" = owusuduahephraim1
test "${GITHUB_TRIGGERING_ACTOR:-}" = "$GITHUB_ACTOR"
test "${GITHUB_REF:-}" = refs/heads/main
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${REPORT_APPROVAL_RELEASE_ACTION:-}" = AUTHORIZE_OPTIONAL_REPORT_APPROVAL_RELEASE
if [ "$mode" = apply ]; then
  test "${REPORT_APPROVAL_RELEASE_PREFLIGHT_PASSED:-}" = true
fi
command -v psql >/dev/null
command -v node >/dev/null
test -f source/database/reference-compat/0105_optional_principal_report_approval.sql

# The repository secret can point at Neon's default DB and pooled
# PgBouncer hostname. Use the existing production Neon normalizer to select
# the direct sibling endpoint, without changing credentials or the TLS mode.
# Independently verify the physical branch, primary compute, DB and role
# before tenant discovery or any writes. No URL is logged.
BOOTSTRAP_DATABASE_URL="$(node source/scripts/report-approval-neon-control-url.mjs)"
echo "::add-mask::$BOOTSTRAP_DATABASE_URL"
export BOOTSTRAP_DATABASE_URL
read_sql(){ PGOPTIONS='-c default_transaction_read_only=on' psql -XqAt -v ON_ERROR_STOP=1 "$1" -c "$2"; }
# This is the independently verified production main branch, not the synthetic QA branch.
# Do not infer identity from the credential's host name.
PRODUCTION_BRANCH_ID="br-billowing-sun-b5jctvmk"
attest_production_branch(){
  local url="$1" expected_db="$2" actual expected
  expected="$PRODUCTION_BRANCH_ID|primary|$expected_db|edusentia_runtime"
  actual="$(read_sql "$url" "select concat_ws('|',current_setting('neon.branch_id',true),current_setting('neon.compute_mode',true),current_database(),current_user)")"
  if [ "$actual" != "$expected" ]; then
    echo "::error::REPORT_APPROVAL_PRODUCTION_NEON_BRANCH_COMPUTE_DATABASE_OR_ROLE_MISMATCH" >&2
    return 1
  fi
}
attest_production_branch "$BOOTSTRAP_DATABASE_URL" edusentia
test "$(read_sql "$BOOTSTRAP_DATABASE_URL" 'select current_database()')" = edusentia
test "$(read_sql "$BOOTSTRAP_DATABASE_URL" 'select current_user')" = edusentia_runtime
test "$(read_sql "$BOOTSTRAP_DATABASE_URL" "select count(*) from pg_database where datname='edusentia_tenant_template'")" = 1
test "$(read_sql "$BOOTSTRAP_DATABASE_URL" "select datallowconn::text from pg_database where datname='edusentia_tenant_template'")" = false

mapfile -t TENANTS < <(read_sql "$BOOTSTRAP_DATABASE_URL" "select tenant_id||'|'||tenant_code||'|'||database_name
from platform.tenant_control where database_state='isolated_ready' and database_name is not null
order by tenant_code")
test "${#TENANTS[@]}" -ge 1

make_url(){
  BOOTSTRAP_DATABASE_URL="$BOOTSTRAP_DATABASE_URL" TARGET_DB="$1" node --input-type=module <<'NODE'
const u=new URL(process.env.BOOTSTRAP_DATABASE_URL);
u.pathname="/"+process.env.TARGET_DB;
process.stdout.write(u.toString());
NODE
}
verify_schema(){
  local url="$1" expected="$2" code="$3"
  attest_production_branch "$url" "$expected"
  test "$(read_sql "$url" 'select current_database()')" = "$expected"
  test "$(read_sql "$url" 'select current_user')" = edusentia_runtime
  if [ "$expected" != edusentia_tenant_template ]; then
    test "$(read_sql "$url" "select code from app.tenants order by created_at limit 1")" = "$code"
  else
    test "$(read_sql "$url" 'select count(*) from app.tenants')" = 0
  fi
  test "$(read_sql "$url" "select count(*) from app.schema_migrations where version='0085_report_attendance_and_comment_approval'")" = 1
  test "$(read_sql "$url" "select to_regprocedure('public.transition_report_status(uuid,public.report_status,text,integer)') is not null")" = t
  test "$(read_sql "$url" "select to_regprocedure('public.allowed_report_transitions(uuid)') is not null")" = t
  test "$(read_sql "$url" "select to_regprocedure('public.bulk_transition_class_reports(uuid,uuid,public.report_status,text)') is not null")" = t
  test "$(read_sql "$url" "select to_regclass('public.report_publications') is not null")" = t
}
verify_migrated(){
  local url="$1"
  local result
  result="$(read_sql "$url" "
    select
      (select count(*)=1 from app.schema_migrations where version='0105_optional_principal_report_approval')
      and exists(select 1 from information_schema.columns
        where table_schema='public' and table_name='report_publications' and column_name='approval_method')
      and to_regprocedure('public.report_principal_approval_is_optional()') is not null
      and position('direct_publication' in pg_get_functiondef('public.transition_report_status(uuid,public.report_status,text,integer)'::regprocedure))>0
      and position('report_principal_approval_is_optional' in pg_get_functiondef('public.allowed_report_transitions(uuid)'::regprocedure))>0
      and has_function_privilege('edusentia_worker_runtime','public.transition_report_status(uuid,public.report_status,text,integer)','execute')
  ")"
  test "$result" = t
}
apply_one(){
  local url="$1" schema_granted=false
  local before after
  before="$(read_sql "$url" "select
    (select count(*) from public.student_reports)||':'||
    (select count(*) from public.subject_results)||':'||
    (select count(*) from public.assessment_score_entries)")"
  if [ "$(read_sql "$url" "select has_schema_privilege('edusentia_runtime','public','create')")" != t ]; then
    # Match the restricted existing certified tenant-migration installer behavior.
    psql -Xq -v ON_ERROR_STOP=1 "$url" -c "set role edusentia_provisioner" \
      -c "grant usage,create on schema public to edusentia_runtime"
    schema_granted=true
  fi
  cleanup(){
    if [ "$schema_granted" = true ]; then
      psql -Xq -v ON_ERROR_STOP=1 "$url" -c "set role edusentia_provisioner" \
        -c "revoke create on schema public from edusentia_runtime" || {
          echo "::error::CRITICAL: Could not revoke temporary schema CREATE privilege"
          return 1
        }
    fi
  }
  trap cleanup EXIT
  psql -Xq -v ON_ERROR_STOP=1 "$url" -f source/database/reference-compat/0105_optional_principal_report_approval.sql
  cleanup
  schema_granted=false
  trap - EXIT
  verify_migrated "$url"
  after="$(read_sql "$url" "select
    (select count(*) from public.student_reports)||':'||
    (select count(*) from public.subject_results)||':'||
    (select count(*) from public.assessment_score_entries)")"
  test "$before" = "$after" || {
    echo "::error::Protected academic baseline changed while adding report policy"; exit 1;
  }
}
for row in "${TENANTS[@]}"; do
  IFS='|' read -r id code database_name <<< "$row"
  [[ "$id" =~ ^[0-9a-fA-F-]{36}$ ]] && [[ "$code" =~ ^[A-Z0-9][A-Z0-9_-]{2,31}$ ]] &&
    [[ "$database_name" =~ ^edusentia_[a-z0-9_]{3,50}$ ]] || {
      echo "::error::Unsafe isolated tenant registry row"; exit 1;
    }
  case "$database_name" in
    edusentia_tenant_template|edusentia_ci_*|edusentia_final_*|edusentia_lifecycle_*|edusentia_ref_ci_*)
      echo "::error::Reserved tenant database cannot be mutated"; exit 1;;
  esac
  url="$(make_url "$database_name")"
  echo "::add-mask::$url"
  verify_schema "$url" "$database_name" "$code"
  if [ "$mode" = apply ]; then
    (apply_one "$url")
  else
    echo "AUDITED: $code isolated academic report functions; no tenant write."
  fi
done

# The future-tenant template is deliberately connection-locked. Never unlock
# during read-only preflight. For a protected apply, lock it back even on error.
if [ "$mode" = apply ]; then
  template="edusentia_tenant_template"
  owner="$(read_sql "$BOOTSTRAP_DATABASE_URL" "select pg_get_userbyid(datdba) from pg_database where datname='edusentia_tenant_template'")"
  case "$owner" in edusentia_provisioner|edusentia_runtime|edusentia_owner) ;; *)
    echo "::error::Unrecognized tenant template owner"; exit 1;;
  esac
  change_template_connections(){
    local allowed="$1"
    if [ "$owner" = edusentia_owner ]; then
      psql -Xq -v ON_ERROR_STOP=1 "$BOOTSTRAP_DATABASE_URL" -c "alter database edusentia_tenant_template with allow_connections $allowed"
    else
      psql -Xq -v ON_ERROR_STOP=1 "$BOOTSTRAP_DATABASE_URL" -c "set role $owner" \
        -c "alter database edusentia_tenant_template with allow_connections $allowed"
    fi
  }
  relock(){
    if ! change_template_connections false; then
      echo "::error::CRITICAL tenant template could not be relocked"; exit 1
    fi
  }
  trap relock EXIT
  change_template_connections true
  url="$(make_url "$template")"
  echo "::add-mask::$url"
  verify_schema "$url" "$template" ""
  (apply_one "$url")
  relock
  trap - EXIT
  test "$(read_sql "$BOOTSTRAP_DATABASE_URL" "select datallowconn::text from pg_database where datname='edusentia_tenant_template'")" = false
  echo "REPORT_APPROVAL_PROTECTED_TENANT_AND_TEMPLATE_MIGRATIONS_PASSED"
else
  echo "REPORT_APPROVAL_READ_ONLY_SCHEMA_PREFLIGHT_PASSED"
fi
