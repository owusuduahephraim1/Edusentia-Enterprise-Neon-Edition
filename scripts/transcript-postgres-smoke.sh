#!/usr/bin/env bash
# Private, disposable cluster. No application credentials or remote connections.
set -euo pipefail
export PATH="$(pg_config --bindir):$PATH"
tmp=$(mktemp -d /tmp/transcript.XXXXXXXX)
trap 'pg_ctl -D "$tmp/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
initdb -D "$tmp/db" -A trust -E UTF8 --locale=C >/dev/null
pg_ctl -D "$tmp/db" -o "-k $tmp -c listen_addresses='' -p 55438" -w start
dir=database/reference-compat
sed -n '/^CREATE OR REPLACE FUNCTION public.build_student_transcript_snapshot(/,/^revoke all on function public.build_student_transcript_snapshot(/p' "$dir"/0045d_certified_rpc_helper_closure.sql >"$tmp/base.sql"
sed -n '/^CREATE OR REPLACE FUNCTION public.issue_student_transcript(/,/^grant execute on function public.verify_transcript(/p' "$dir"/0048_certified_provider_rpc_neon_r2.sql >>"$tmp/base.sql"
sed -n '/^CREATE OR REPLACE FUNCTION public.delete_transcript_issuance_permanently(/,/^grant execute on function public.delete_transcript_issuance_permanently(/p' "$dir"/0046_certified_reference_rpc_bulk.sql >>"$tmp/base.sql"
psql -X -v ON_ERROR_STOP=1 -h "$tmp" -p 55438 -d postgres -U "$(id -un)" -v base="$tmp/base.sql" -f scripts/transcript-postgres-smoke.sql
