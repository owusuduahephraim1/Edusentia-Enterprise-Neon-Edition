#!/bin/sh
# Full logical PostgreSQL snapshot recovery: disposable synthetic CI only.
# Runs solely inside the pre-created postgres:16-alpine service container.
# No host connection strings, Neon credentials, actual student records or R2.
set -eu
SRC=edusentia_nis_real_recovery_20261208
DST=edusentia_nis_real_recovery_20261209
ROLE=synthetic_recovery
export PGPASSWORD=synthetic-ci-only

if [ "${NIS_SYNTHETIC_PG_SERVICE:-}" != "1" ]; then
  echo "REFUSED: disposable CI PostgreSQL service required" >&2
  exit 2
fi
if [ "$SRC" = "edusentia_nis_000001" ] || [ "$DST" = "edusentia_nis_000001" ]; then
  echo "REFUSED: live Nipe production database" >&2
  exit 2
fi
psql -X -v ON_ERROR_STOP=1 -U "$ROLE" -d "$SRC" <<'SQL'
CREATE SCHEMA IF NOT EXISTS app;
CREATE SCHEMA IF NOT EXISTS academics;
CREATE SCHEMA IF NOT EXISTS authn;
CREATE SCHEMA IF NOT EXISTS audit;
CREATE SCHEMA IF NOT EXISTS documents;
CREATE SCHEMA IF NOT EXISTS finance;
CREATE SCHEMA IF NOT EXISTS services;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE public.nis_ci_school (id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE app.nis_ci_tenant (id text PRIMARY KEY, school_id text NOT NULL REFERENCES public.nis_ci_school(id));
CREATE TABLE academics.nis_ci_class (id text PRIMARY KEY, school_id text NOT NULL REFERENCES public.nis_ci_school(id));
CREATE TABLE authn.nis_ci_user (id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES app.nis_ci_tenant(id));
CREATE TABLE audit.nis_ci_event (id text PRIMARY KEY, actor_id text NOT NULL REFERENCES authn.nis_ci_user(id));
CREATE TABLE documents.nis_ci_certificate (id text PRIMARY KEY, school_id text NOT NULL REFERENCES public.nis_ci_school(id));
CREATE TABLE finance.nis_ci_payment (id text PRIMARY KEY, tenant_id text NOT NULL REFERENCES app.nis_ci_tenant(id));
CREATE TABLE services.nis_ci_incident (id text PRIMARY KEY, school_id text NOT NULL REFERENCES public.nis_ci_school(id));
CREATE TABLE storage.nis_ci_object_metadata (id text PRIMARY KEY, school_id text NOT NULL REFERENCES public.nis_ci_school(id));
INSERT INTO public.nis_ci_school VALUES ('SYNTHETIC-NIS','synthetic-only');
INSERT INTO app.nis_ci_tenant VALUES ('SYNTHETIC-TENANT','SYNTHETIC-NIS');
INSERT INTO academics.nis_ci_class VALUES ('SYNTHETIC-CLASS','SYNTHETIC-NIS');
INSERT INTO authn.nis_ci_user VALUES ('SYNTHETIC-USER','SYNTHETIC-TENANT');
INSERT INTO audit.nis_ci_event VALUES ('SYNTHETIC-EVENT','SYNTHETIC-USER');
INSERT INTO documents.nis_ci_certificate VALUES ('SYNTHETIC-CERTIFICATE','SYNTHETIC-NIS');
INSERT INTO finance.nis_ci_payment VALUES ('SYNTHETIC-PAYMENT','SYNTHETIC-TENANT');
INSERT INTO services.nis_ci_incident VALUES ('SYNTHETIC-INCIDENT','SYNTHETIC-NIS');
INSERT INTO storage.nis_ci_object_metadata VALUES ('SYNTHETIC-R2-METADATA','SYNTHETIC-NIS');
SQL

pg_dump --format=custom --no-owner --no-acl \
  --file=/tmp/nis-synthetic-complete.dump --username="$ROLE" "$SRC"
# The target is a wholly distinct empty database, never the source.
psql -X -v ON_ERROR_STOP=1 -U "$ROLE" -d postgres \
  -c "CREATE DATABASE $DST"
pg_restore --single-transaction --exit-on-error --no-owner --no-acl \
  --username="$ROLE" --dbname="$DST" /tmp/nis-synthetic-complete.dump

# Independently assert that all nine declared schemas, rows and FK links
# exist in the restored database. Do not print any real school data.
test "$(psql -X -At -v ON_ERROR_STOP=1 -U "$ROLE" -d "$DST" -c "
WITH counts AS (
 SELECT (SELECT COUNT(*) FROM public.nis_ci_school) AS school,
 (SELECT COUNT(*) FROM app.nis_ci_tenant) AS tenant,
 (SELECT COUNT(*) FROM academics.nis_ci_class) AS academics,
 (SELECT COUNT(*) FROM authn.nis_ci_user) AS authentication,
 (SELECT COUNT(*) FROM audit.nis_ci_event) AS audit,
 (SELECT COUNT(*) FROM documents.nis_ci_certificate) AS documents,
 (SELECT COUNT(*) FROM finance.nis_ci_payment) AS finance,
 (SELECT COUNT(*) FROM services.nis_ci_incident) AS services,
 (SELECT COUNT(*) FROM storage.nis_ci_object_metadata) AS storage
) SELECT school+tenant+academics+authentication+audit+documents+finance+services+storage
  FROM counts;")" = "9"
test "$(psql -X -At -v ON_ERROR_STOP=1 -U "$ROLE" -d "$DST" -c "
SELECT COUNT(*) FROM audit.nis_ci_event e
JOIN authn.nis_ci_user u ON u.id=e.actor_id
JOIN app.nis_ci_tenant t ON t.id=u.tenant_id
JOIN public.nis_ci_school s ON s.id=t.school_id;")" = "1"
test "$(psql -X -At -v ON_ERROR_STOP=1 -U "$ROLE" -d "$DST" -c "
SELECT COUNT(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE c.relkind IN ('r','p') AND c.relname LIKE 'nis_ci_%'
AND n.nspname IN ('public','app','academics','authn','audit',
 'documents','finance','services','storage');")" = "9"
echo "PASS: synthetic PostgreSQL full logical archive restored across all nine schemas"
echo "NOTE: zero real Nipe production records or R2 objects have been restored"
