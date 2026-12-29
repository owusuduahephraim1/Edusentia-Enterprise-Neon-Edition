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
    psql "$url" -X -v ON_ERROR_STOP=1 -f database/reference-compat/0129_shs_learning_paths.sql > /dev/null
    psql "$url" -X -v ON_ERROR_STOP=1 -f qa/shs/tenant.sql
    psql "$url" -X -v ON_ERROR_STOP=1 -f qa/shs/legacy-profile.sql
    if [[ "$url" == "$SHS_URL" ]]; then
      sed '/^begin;$/d; /^commit;$/d' database/reference-compat/0129_shs_learning_paths.sql > "$scratch/reinstall.sql"
      psql "$url" -XAt -v ON_ERROR_STOP=1 -v reinstall="$scratch/reinstall.sql" -f qa/shs/inspect.sql -f qa/shs/coverage.sql
    fi
  done
  node qa/shs/accept.mjs "$BASIC_DB" "$SHS_DB"
)
