#!/usr/bin/env bash
# Schema-only owner-protected SBA repair: correct the report-write marker before INSERT.
set -euo pipefail
: "${BOOTSTRAP_DATABASE_URL:?Protected production Neon runtime URL required}"
mode="${1:-}"
case "$mode" in audit|apply) ;; *) echo "::error::Use audit or apply"; exit 1;; esac
test "${GITHUB_REPOSITORY:-}" = owusuduahephraim1/Edusentia-Enterprise-Neon-Edition
test "${GITHUB_ACTOR:-}" = owusuduahephraim1
test "${GITHUB_TRIGGERING_ACTOR:-}" = "$GITHUB_ACTOR"
test "${GITHUB_REF:-}" = refs/heads/main
test "${GITHUB_EVENT_NAME:-}" = workflow_dispatch
test "${SBA_SAVE_RELEASE_ACTION:-}" = AUTHORIZE_SBA_EXISTING_REPORT_0107_RELEASE
if [ "$mode" = apply ]; then
  test "${SBA_SAVE_RELEASE_PREFLIGHT_PASSED:-}" = true
fi
command -v psql >/dev/null
command -v node >/dev/null
test -f source/database/reference-compat/0107_sba_existing_report_write_guard.sql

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
  test "$(read_sql "$url" "select to_regclass('public.student_reports') is not null")" = t
  test "$(read_sql "$url" "select to_regprocedure('public.generate_report_number(uuid)') is not null")" = t
  test "$(read_sql "$url" "select count(*) from app.schema_migrations where version='0105_optional_principal_report_approval'")" = 1
  test "$(read_sql "$url" "select count(*) from app.schema_migrations where version='0100_sba_scores_entry_foundation'")" = 1
  test "$(read_sql "$url" "select to_regprocedure('public.sba_workspace(text,jsonb)') is not null")" = t
}
verify_migrated(){
  local url="$1" result
  result="$(read_sql "$url" "
    select
      (select count(*)=1 from app.schema_migrations
         where version='0107_sba_existing_report_write_guard')
      and to_regprocedure('public.sba_workspace(text,jsonb)') is not null
      and position('SBA_REPORT_WRITE_GUARD_BEFORE_SUBJECT_INSERT_V1' in
        pg_get_functiondef('public.sba_workspace(text,jsonb)'::regprocedure))>0
      and position('PERFORM set_config(''app.report_write'',''on'',true)' in
        pg_get_functiondef('public.sba_workspace(text,jsonb)'::regprocedure))<
        position('IF v_result IS NULL THEN' in
          pg_get_functiondef('public.sba_workspace(text,jsonb)'::regprocedure))
      and has_function_privilege('edusentia_worker_runtime',
        'public.sba_workspace(text,jsonb)','EXECUTE')
  ")"
  test "$result" = t
}
# Return only an opaque digest: never expose learners, scores, report text, identifiers,
# names, academic history, or any account data in the GitHub Actions log.
canonical_digest(){
  local url="$1"
  read_sql "$url" "select md5(
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.students x),'')||':'||
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.enrollments x),'')||':'||
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.student_reports x),'')||':'||
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.subject_results x),'')||':'||
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.assessment_score_entries x),'')||':'||
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.report_revisions x),'')||':'||
    coalesce((select string_agg(md5(to_jsonb(x)::text),'|' order by x.id) from public.report_publications x),'')
  )"
}
apply_one(){
  local url="$1" schema_granted=false
  local before after
  before="$(canonical_digest "$url")"
  [[ "$before" =~ ^[a-f0-9]{32}$ ]] || {
    echo "::error::Unable to attest canonical academic record digest"; exit 1;
  }
  if [ "$(read_sql "$url" "select has_schema_privilege('edusentia_runtime','public','create')")" != t ]; then
    psql -Xq -v ON_ERROR_STOP=1 "$url" -c "set role edusentia_provisioner" \
      -c "grant usage,create on schema public to edusentia_runtime"
    schema_granted=true
  fi
  cleanup(){
    if [ "$schema_granted" = true ]; then
      psql -Xq -v ON_ERROR_STOP=1 "$url" -c "set role edusentia_provisioner" \
        -c "revoke create on schema public from edusentia_runtime" || {
          echo "::error::CRITICAL: Temporary public CREATE privilege could not be revoked"
          return 1
        }
    fi
  }
  trap cleanup EXIT
  psql -Xq -v ON_ERROR_STOP=1 "$url" \
    -f source/database/reference-compat/0107_sba_existing_report_write_guard.sql
  cleanup
  schema_granted=false
  trap - EXIT
  verify_migrated "$url"
  after="$(canonical_digest "$url")"
  test "$before" = "$after" || {
    echo "::error::Protected academic digest changed during schema-only subject-result guard repair"
    exit 1
  }
  echo "PASS: schema-only SBA existing-report guard installed with unchanged academic record fingerprint."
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
  echo "SBA_EXISTING_REPORT_0107_ALL_TENANTS_AND_TEMPLATE_PASSED"
else
  echo "SBA_EXISTING_REPORT_0107_READ_ONLY_PREFLIGHT_PASSED"
fi
