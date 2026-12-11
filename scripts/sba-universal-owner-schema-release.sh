#!/usr/bin/env bash
# Controlled schema-only release: one active isolated Nipe tenant and one
# locked new-school template. Never rewrites or invents assessment marks.
set -euo pipefail
test -n "$BOOTSTRAP_DATABASE_URL"
test -f universal/database/reference-compat/0105_universal_five_component_sba.sql
command -v psql >/dev/null
command -v node >/dev/null

NIS_DB="edusentia_nis_000001"
TEMPLATE_DB="edusentia_tenant_template"
SCHEMA_FILE="universal/database/reference-compat/0105_universal_five_component_sba.sql"
MIGRATION="0105_universal_five_component_sba"
NEON_PRODUCTION_BRANCH="br-billowing-sun-b5jctvmk"
# GitHub's protected secret may use a Neon pooled endpoint or a hostname
# rotated by Neon. Normalize to a direct URL without changing the credentials.
# Verify the actual branch/primary/database/runtime role using server metadata
# before accessing the tenant registry or doing any writes.
MASTER="$(node source/scripts/sba-universal-neon-target.mjs edusentia)"
NIS_URL="$(node source/scripts/sba-universal-neon-target.mjs "$NIS_DB")"
TEMPLATE_URL="$(node source/scripts/sba-universal-neon-target.mjs "$TEMPLATE_DB")"
echo "::add-mask::$MASTER"
echo "::add-mask::$NIS_URL"
echo "::add-mask::$TEMPLATE_URL"
attest_production_branch() {
  local actual expected
  expected="$NEON_PRODUCTION_BRANCH|primary|$2|edusentia_runtime"
  actual="$(psql "$1" -XAt -v ON_ERROR_STOP=1 -c \
    "select concat_ws('|',current_setting('neon.branch_id',true),\
      current_setting('neon.compute_mode',true),current_database(),current_user)")"
  if [ "$actual" != "$expected" ]; then
    echo "::error::Protected Neon secret is not the reviewed production main branch, primary compute, database and runtime role. No migration executed."
    return 1
  fi
}
attest_production_branch "$MASTER" edusentia
attest_production_branch "$NIS_URL" "$NIS_DB"
test "$(psql "$MASTER" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from platform.tenant_control where tenant_code='NIS-000001' and database_name='edusentia_nis_000001' and status='active' and database_state='isolated_ready'")" = "1"
test "$(psql "$MASTER" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from platform.tenant_control where status='active' and database_state='isolated_ready'")" = "1" || {
  echo "::error::Tenant inventory changed; owner must review each school before applying"; exit 1;
}
test "$(psql "$MASTER" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from pg_database where datname='edusentia_nis_000001'")" = "1"
test "$(psql "$MASTER" -XAt -v ON_ERROR_STOP=1 -c "select pg_get_userbyid(datdba)||'|'||datallowconn::text from pg_database where datname='edusentia_tenant_template'")" = "edusentia_provisioner|false"
test "$(psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c "select current_database()||'|'||current_user")" = "edusentia_nis_000001|edusentia_runtime"
test "$(psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c "select string_agg(code,',') from app.tenants")" = "NIS-000001"
test "$(psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from app.tenants")" = "1"

# Hash the actual canonical report cards and scores before and after the
# additive migration, without extracting any learner values from Neon.
fingerprint() {
  psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c "
    select md5(
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.id),'') from public.students x) || ':' ||
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.id),'') from public.enrollments x) || ':' ||
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.id),'') from public.student_reports x) || ':' ||
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.id),'') from public.subject_results x) || ':' ||
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.id),'') from public.assessment_score_entries x) || ':' ||
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.id),'') from public.assessment_schemes x) || ':' ||
      (select coalesce(string_agg(md5(to_jsonb(x)::text),'|' order by x.class_id,x.subject_id,x.term_id),'') from public.sba_entry_scopes x)
    );"
}
BEFORE="$(fingerprint)"
[[ "$BEFORE" =~ ^[0-9a-f]{32}$ ]] || { echo "::error::Canonical school digest unavailable"; exit 1; }

# Existing school: install only the tenant-neutral schema and controlled RPC.
# No automatic school policy approvals, report edits or score conversions.
MIGRATED="$(psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from app.schema_migrations where version='$MIGRATION'")"
case "$MIGRATED" in 0|1) ;; *) echo "::error::Ambiguous existing migration";exit 1;; esac
TEMP_CREATE=false
TEMPLATE_UNLOCKED=false
cleanup() {
  rc=$?
  trap - EXIT
  if "$TEMP_CREATE"; then
    psql "$NIS_URL" -X -v ON_ERROR_STOP=1 \
      -c "set role edusentia_provisioner" \
      -c "revoke create on schema public from edusentia_runtime" >/dev/null || rc=1
  fi
  if "$TEMPLATE_UNLOCKED"; then
    psql "$MASTER" -X -v ON_ERROR_STOP=1 \
      -c "set role edusentia_provisioner" \
      -c "alter database edusentia_tenant_template with allow_connections false" >/dev/null || rc=1
  fi
  if [ "$rc" -ne 0 ]; then
    echo "::error::Universal SBA release stopped. Verify template is re-locked and no school marks changed."
  fi
  exit "$rc"
}
trap cleanup EXIT

if [ "$MIGRATED" = "0" ]; then
  if [ "$(psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c "select has_schema_privilege('edusentia_runtime','public','create')")" = "f" ]; then
    psql "$NIS_URL" -X -v ON_ERROR_STOP=1 \
      -c "set role edusentia_provisioner" \
      -c "grant usage,create on schema public to edusentia_runtime" >/dev/null
    TEMP_CREATE=true
  fi
  psql "$NIS_URL" -X -v ON_ERROR_STOP=1 -f "$SCHEMA_FILE" >/dev/null
  psql "$NIS_URL" -X -v ON_ERROR_STOP=1 -c \
    "insert into app.schema_migrations(version) values('$MIGRATION') on conflict do nothing" >/dev/null
fi
test "$(psql "$NIS_URL" -XAt -v ON_ERROR_STOP=1 -c \
  "select to_regprocedure('public.sba_standardize_school_scopes(jsonb)') is not null and
          has_function_privilege('edusentia_worker_runtime','public.sba_standardize_school_scopes(jsonb)','execute') and
          not has_table_privilege('edusentia_worker_runtime','public.sba_universal_standard_audit','insert')")" = "t"
AFTER="$(fingerprint)"
test "$BEFORE" = "$AFTER" || {
  echo "::error::Historical student, report, component or school scope digest changed"; exit 1;
}
echo "NIS additive migration and exact canonical score/report digest parity verified."

# New-school provisioning: update only the *locked* template, never the master.
# Arm the recovery trap before the privilege-changing statement, so even
# a partial connection-policy operation is followed by a relock attempt.
TEMPLATE_UNLOCKED=true
psql "$MASTER" -X -v ON_ERROR_STOP=1 \
  -c "set role edusentia_provisioner" \
  -c "alter database edusentia_tenant_template with allow_connections true" >/dev/null
attest_production_branch "$TEMPLATE_URL" "$TEMPLATE_DB"
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "select current_database()")" = "$TEMPLATE_DB"
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from app.tenants")" = "0"
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from public.students")" = "0"
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from public.assessment_score_entries")" = "0"
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from public.student_reports")" = "0"
TEMPLATE_MIGRATED="$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "select count(*) from app.schema_migrations where version='$MIGRATION'")"
case "$TEMPLATE_MIGRATED" in 0|1) ;; *) echo "::error::Ambiguous template migration";exit 1;; esac
if [ "$TEMPLATE_MIGRATED" = "0" ]; then
  psql "$TEMPLATE_URL" -X -v ON_ERROR_STOP=1 -f "$SCHEMA_FILE" >/dev/null
  psql "$TEMPLATE_URL" -X -v ON_ERROR_STOP=1 -c \
    "insert into app.schema_migrations(version) values('$MIGRATION') on conflict do nothing" >/dev/null
fi
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "
    select count(*)=5 and coalesce(sum(c.weight),0)=100
    from public.assessment_components c
    join public.assessment_schemes s on s.id=c.scheme_id
    where s.name='Edusentia SBA 50:50 Five-Component Default'
      and s.active and s.deleted_at is null")" = "t"
test "$(psql "$TEMPLATE_URL" -XAt -v ON_ERROR_STOP=1 -c "
    select count(*)=1 from public.assessment_schemes
    where name='Edusentia SBA 50:50 Five-Component Default'
      and active and deleted_at is null")" = "t"
echo "Certified new-school template now has the five-component 50:50 standard."

# Explicit relock before other production actions; an EXIT trap also enforces it.
psql "$MASTER" -X -v ON_ERROR_STOP=1 \
  -c "set role edusentia_provisioner" \
  -c "alter database edusentia_tenant_template with allow_connections false" >/dev/null
test "$(psql "$MASTER" -XAt -v ON_ERROR_STOP=1 \
  -c "select datallowconn::text from pg_database where datname='edusentia_tenant_template'")" = "false"
TEMPLATE_UNLOCKED=false
echo "PASS: NIS canonical marks unchanged, template relocked, universal SBA schema present."
