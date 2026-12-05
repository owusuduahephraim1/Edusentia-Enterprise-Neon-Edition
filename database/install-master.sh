#!/usr/bin/env bash
set -euo pipefail
: "${BOOTSTRAP_DATABASE_URL:?BOOTSTRAP_DATABASE_URL is required}"

shopt -s nullglob
migrations=(database/migrations/*.sql)
if [ "${#migrations[@]}" -eq 0 ]; then
  echo "No master migrations were found." >&2
  exit 1
fi

printf 'Reconciling %s master migrations in lexical order.\n' "${#migrations[@]}"
for migration in "${migrations[@]}"; do
  version="$(basename "$migration" .sql)"
  installed="0"
  if [ "$(psql "$BOOTSTRAP_DATABASE_URL" -Atc "select to_regclass('app.schema_migrations') is not null")" = "t" ]; then
    installed="$(psql "$BOOTSTRAP_DATABASE_URL" -Atc "select count(*) from app.schema_migrations where version='$version'")"
  fi

  if [ "$installed" = "1" ]; then
    echo "==> $migration already installed; skipping"
    continue
  fi

  # The disposable GitHub Actions runtime schema smoke has no production
  # schema-owner session. Migration 0025m deliberately refuses runtime login.
  # Skip it ONLY for the isolated edusentia_ci_* database in that test.
  # Owner execution and grants are covered by Licence Renewal SQL Acceptance.
  if [ "$version" = "0025m_license_renewal_runtime_grants" ] &&
     [ "${EDUSENTIA_CI_RUNTIME_SMOKE:-}" = "1" ]; then
    [ "${GITHUB_ACTIONS:-}" = "true" ] || {
      echo "CI-only migration deferment requires GitHub Actions." >&2
      exit 1
    }
    ci_database="$(psql "$BOOTSTRAP_DATABASE_URL" -XqAt -v ON_ERROR_STOP=1 -c "select current_database()")"
    ci_user="$(psql "$BOOTSTRAP_DATABASE_URL" -XqAt -v ON_ERROR_STOP=1 -c "select current_user")"
    case "$ci_database" in
      edusentia_ci_*) ;;
      *) echo "Refusing owner-only migration deferment outside disposable CI database." >&2; exit 1 ;;
    esac
    [ "$ci_user" = "edusentia_runtime" ] || {
      echo "CI-only migration deferment requires a runtime smoke identity." >&2
      exit 1
    }
    echo "==> CI runtime-only smoke: deferring owner-required 0025m; owner SQL acceptance runs separately"
    continue
  fi

  echo "==> applying $migration"
  psql "$BOOTSTRAP_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
done

EXPECTED="$(basename "${migrations[-1]}" .sql | grep -oE '^[0-9]+')"
ACTUAL="$(psql "$BOOTSTRAP_DATABASE_URL" -Atc "select schema_version from app.release_identity where edition='Edusentia Enterprise Neon Edition' limit 1")"
if [ "$ACTUAL" != "$EXPECTED" ]; then
  echo "Master schema verification failed. Expected $EXPECTED, received $ACTUAL." >&2
  exit 1
fi

echo "Master Neon schema is current at $ACTUAL."
