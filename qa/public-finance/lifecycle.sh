#!/usr/bin/env bash
set -euo pipefail
export PATH="$(pg_config --bindir):$PATH"
scratch=$(mktemp -d)
export PGHOST="$scratch" PGDATA="$scratch/data" PGUSER=postgres
initdb --auth-local=trust --auth-host=reject --username=postgres --encoding=UTF8 --locale=C.UTF-8 >/dev/null
pg_ctl -o "-k $scratch -c listen_addresses=''" -l "$scratch/pg.log" start
trap 'pg_ctl stop -m fast' EXIT
psql -X -d postgres -v ON_ERROR_STOP=1 <<'SQL'
create role edusentia_provisioner createdb;
create role edusentia_worker_runtime;
create role edusentia_runtime login;
grant edusentia_provisioner, edusentia_worker_runtime to edusentia_runtime;
SQL
export PGOPTIONS='-c client_min_messages=warning'
export BOOTSTRAP_DATABASE_URL='postgresql:///postgres' CI_TEMPLATE_DATABASE=''
trap 'echo "Synthetic lifecycle failed at ${BASH_SOURCE[0]}:$LINENO"' ERR
set -E
(
  source database/synthetic-school-lifecycle-smoke.sh
  for url in "$BASIC_URL" "$SHS_URL"; do
    TARGET_DATABASE_URL="$url" bash database/reference-compat/install-operational-parity.sh >"$scratch/install.log"
    psql "$url" -X -v ON_ERROR_STOP=1 -f database/public-finance/tenant.sql >/dev/null
  done
  node qa/public-finance/accept.mjs "$BASIC_DB" "$SHS_DB"
  if [[ "$BASIC_SECTOR" == government ]]; then source_db="$BASIC_DB"; else source_db="$SHS_DB"; fi
  [[ "$source_db" =~ ^edusentia_lifecycle_(basic|shs)_[0-9_]+$ ]]
  pg_dump --format=custom --file="$scratch/school.dump" "$source_db"
  createdb restored_finance_qa
  pg_restore --exit-on-error --dbname=restored_finance_qa "$scratch/school.dump"
  signature(){
    psql -XAt -v ON_ERROR_STOP=1 "$1" -c "select md5(string_agg(to_jsonb(f)::text,',' order by id)) from app.public_funds f;select md5(to_jsonb(s)::text) from app.verified_sector s;"
  }
  test "$(signature "$source_db")" = "$(signature restored_finance_qa)"
  test "$(psql -XAt restored_finance_qa -c "select count(*) from app.public_funds where state='approved' and reconciled_at is not null")" = 1
  echo 'PASS synthetic full database restore and ownership, ledger and reconciliation verification'
)
