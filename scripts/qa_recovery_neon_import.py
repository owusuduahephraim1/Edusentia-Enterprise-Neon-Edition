#!/usr/bin/env python3
"""QA-only validated archive-to-fresh-Neon replay (never a live-school restore).

Requires independently certified local candidate, synthetic QA tenant bootstrap,
and a dedicated isolated recovery database on the disposable QA Neon branch.
No live tenant routing, R2 copy, production credentials or cutover is performed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

from qa_recovery_archive import (RESTORE_TABLES, BACKUP_TABLES, AUDIT_AND_PRIVACY_TABLES,
                                 CHUNK, MAX_ARCHIVE, RecoveryRejected, require,
                                 protected_evidence_inventory)

TARGET_DB = "edusentia_backup_restore_finalqa_20261207"
TARGET_ROLE = "edusentia_owner"
QA_BRANCH_HOST = "ep-super-grass-bejvb072-pooler.c-9.us-east-2.aws.neon.tech"
QA_SCHOOL_CODE = "SCH-000000"
QA_PLATFORM_TENANT_CODE = "QA_EDUSENTIA_BILLING"


def digest_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        while part := stream.read(CHUNK):
            h.update(part)
    return h.hexdigest()


def validated_payload(candidate: Path, bootstrap: Path) -> tuple[dict, dict, dict]:
    require(candidate.is_dir() and not candidate.is_symlink(), "QA candidate directory missing")
    evidence_path = candidate / "QA_RECOVERY_EVIDENCE.json"
    database_path = candidate / "QA_DATABASE.json"
    require(evidence_path.is_file() and not evidence_path.is_symlink(), "verified QA evidence missing")
    require(database_path.is_file() and not database_path.is_symlink(), "recovered QA database missing")
    require(database_path.stat().st_size <= 100 * 1024 * 1024, "QA database JSON too large")
    require(bootstrap.is_file() and not bootstrap.is_symlink(), "synthetic QA bootstrap unavailable")
    evidence = json.loads(evidence_path.read_text(encoding="utf8"))
    require(evidence.get("status") == "ISOLATED_QA_CANDIDATE_VERIFIED", "candidate not certified")
    require(evidence.get("synthetic_school_code") == QA_SCHOOL_CODE, "wrong QA tenant")
    require(evidence.get("tables") == 54 and evidence.get("backed_up_tables_checked") == 64,
            "54/64 table inventory not certified")
    require(evidence.get("database_imported") is False and evidence.get("cutover_authorized") is False,
            "QA candidate already used for cutover or import")
    require(re.fullmatch("[a-f0-9]{64}", str(evidence.get("qa_database_sha256", ""))) is not None,
            "missing bound database SHA-256")
    require(re.fullmatch("[a-f0-9]{64}", str(evidence.get("source_archive_sha256", ""))) is not None,
            "source encrypted archive SHA-256 provenance missing")
    require(type(evidence.get("source_archive_bytes")) is int and
            0 < evidence["source_archive_bytes"] <= MAX_ARCHIVE,
            "authenticated source ZIP byte length missing or invalid")
    require(digest_file(database_path) == evidence["qa_database_sha256"],
            "candidate plaintext has changed since authenticated ZIP validation")
    payload = json.loads(database_path.read_text(encoding="utf8"))
    tables = payload.get("tables")
    require(isinstance(tables, dict) and set(tables) == set(BACKUP_TABLES),
            "complete 64-table snapshot required")
    require(all(isinstance(tables[name], list) for name in BACKUP_TABLES),
            "invalid QA table collection")
    # A complete source SHA-256 alone is not enough for release evidence: every
    # archived privacy, retention, security, audit and diagnostic table must
    # remain explicitly accounted for, even if its row count is zero.
    require(evidence.get("protected_evidence_inventory") ==
            protected_evidence_inventory(tables),
            "protected privacy/security/audit inventory differs from authenticated backup")
    require(evidence.get("protected_evidence_rows") ==
            sum(len(tables[name]) for name in AUDIT_AND_PRIVACY_TABLES),
            "protected evidence row total mismatch")
    require(len(tables["students"]) == 0 and len(tables["school_settings"]) == 1
            and len(tables["profiles"]) == 1,
            "live student or incomplete synthetic school/admin identity prohibited")
    require(tables["school_settings"][0].get("tenant_code") == QA_SCHOOL_CODE and
            str(tables["school_settings"][0].get("school_name","")).startswith("QA "),
            "synthetic school code or school identity not supported")
    users = payload.get("auth_users")
    require(isinstance(users, list) and len(users) == 1 and
            re.fullmatch("[^@]+@example\\.(test|invalid)", str(users[0].get("email", "")), re.I) is not None,
            "invalid synthetic auth user")
    require(re.fullmatch("[0-9a-fA-F-]{36}", str(users[0].get("id", ""))) is not None,
            "synthetic user ID invalid")
    admin = tables["profiles"][0]
    require(admin.get("id") == users[0]["id"] and admin.get("role") == "system_admin"
            and admin.get("active") is True and admin.get("mfa_required") is True
            and str(admin.get("full_name", "")).startswith("QA "),
            "synthetic administrator profile must match authenticated user and require MFA")
    bootstrap_rows = json.loads(bootstrap.read_text(encoding="utf8"))
    require(isinstance(bootstrap_rows, list) and len(bootstrap_rows) == 1,
            "one synthetic tenant bootstrap row required")
    tenant = bootstrap_rows[0]
    require(tenant.get("code") == QA_PLATFORM_TENANT_CODE and
            re.fullmatch("[0-9a-fA-F-]{36}", str(tenant.get("id", ""))) is not None
            and str(tenant.get("name","")).startswith("QA "),
            "bootstrap tenant identity invalid")
    require(all(isinstance(tables[n], list) for n in RESTORE_TABLES),
            "54-table operational replay inventory invalid")
    return evidence, payload, tenant


def validated_connection_url(value: str) -> dict:
    require(isinstance(value, str) and value.startswith("postgresql://"), "protected Neon database URL required")
    parsed = urlsplit(value)
    require(parsed.hostname == QA_BRANCH_HOST, "only pinned disposable Neon QA branch allowed")
    require(parsed.username == TARGET_ROLE and parsed.path == "/" + TARGET_DB,
            "destination database or database role is not isolated QA")
    require(parsed.password is not None and len(parsed.password) > 10,
            "dedicated QA database credentials missing")
    require(parse_qs(parsed.query).get("sslmode") == ["require"],
            "Neon QA TLS is required")
    return {"host": parsed.hostname, "database":TARGET_DB, "role":TARGET_ROLE}


def execute(candidate: Path, bootstrap: Path, connection_url: str) -> dict:
    # Imports occur only after all local and URL preflight checks. Never print URL or auth rows.
    evidence, payload, tenant = validated_payload(candidate, bootstrap)
    validated_connection_url(connection_url)
    import psycopg
    from psycopg import sql

    actor = str(payload["auth_users"][0]["id"])
    tables = payload["tables"]
    # This record is authenticated against the archive's QA identity during
    # validated_payload(). The actual replay must use the same checked row.
    admin = tables["profiles"][0]
    expected = {name:len(tables[name]) for name in RESTORE_TABLES}

    with psycopg.connect(connection_url, connect_timeout=15) as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute("set local statement_timeout='240s'")
                cur.execute("""select current_database(),current_user,
                    (select pg_get_userbyid(datdba) from pg_catalog.pg_database
                       where datname=current_database()),
                    to_regprocedure('public.qa_restore_atomic_replay(uuid,jsonb,jsonb,integer,integer,text,text,text,text)') is not null,
                    has_function_privilege('edusentia_worker_runtime',
                      'public.qa_restore_atomic_replay(uuid,jsonb,jsonb,integer,integer,text,text,text,text)','EXECUTE')""")
                actual = cur.fetchone()
                require(actual == (TARGET_DB,TARGET_ROLE,"edusentia_provisioner",True,False),
                        "Neon QA function/owner/permission preflight failed")
                cur.execute("""select
                    (select count(*) from authn.users),
                    (select count(*) from public.profiles),
                    (select count(*) from app.tenants),
                    (select count(*) from public.school_restore_jobs),
                    (select count(*) from app.schema_migrations where version='0093_qa_isolated_atomic_restore_replay')""")
                require(cur.fetchone() == (0,0,0,0,1),
                        "isolated recovery database must be pristine and contain QA migration 0093")
                cur.execute("select pg_advisory_xact_lock(hashtext(%s))",("qa_atomic_restore_"+TARGET_DB,))
                # Insert only explicitly approved bootstrap columns and permit the
                # certified schema's NOT NULL defaults to populate every other
                # field. A full row-type projection would supply NULLs instead.
                cur.execute("""insert into app.tenants(id,code,name)
                    select r.id,r.code,r.name
                    from jsonb_to_recordset(%s::jsonb) as r(id uuid,code text,name text)""",
                            (json.dumps([tenant]),))
                # The authenticated source fixture carries auth identity only.
                # Derive its required NOT NULL display name from the SAME
                # SHA-verified, MFA-certified synthetic administrator profile.
                # Never admit a missing/unchecked name as NULL or synthesize a
                # production identity: the entire importer is QA-only.
                cur.execute("""insert into authn.users(id,email,display_name)
                    select r.id,r.email,%s::text
                    from jsonb_to_recordset(%s::jsonb) as r(id uuid,email text)""",
                            (admin["full_name"],json.dumps(payload["auth_users"])))
                # The isolated QA authn trigger initially grants an ordinary
                # viewer profile. Establish the specifically validated synthetic
                # system administrator only inside this pristine recovery DB.
                cur.execute("""update public.profiles
                    set role='system_admin',full_name=%s,mfa_required=true
                    where id=%s::uuid""",(admin["full_name"],actor))
                require(cur.rowcount==1,"QA synthetic administrator was not initialized")
                for key,value in (("app.user_id",actor),("app.role","system_admin"),
                                  ("app.aal","2"),("app.tenant_id",str(tenant["id"]))):
                    cur.execute("select set_config(%s,%s,true)",(key,value))
                # Persist the same authenticated original ZIP fingerprint and
                # byte length verified by the R2 readback and SHA-verified
                # source archive. Never put placeholder data in the audit job.
                cur.execute("""select public.school_restore_begin(
                    'qa-authenticated-source-archive.zip',
                    'restore-imports/11111111-1111-4111-8111-111111111111.zip',
                    %s,%s,%s::uuid)""",
                    (evidence["source_archive_sha256"],evidence["source_archive_bytes"],actor))
                job = cur.fetchone()[0]
                cur.execute("select public.school_restore_set_status(%s::uuid,'validating','','')",(job,))
                cur.execute("""select public.qa_restore_atomic_replay(
                    %s::uuid,%s::jsonb,%s::jsonb,1,1,%s,%s,%s,%s)""",
                    (job,json.dumps({name:tables[name] for name in RESTORE_TABLES}),
                     json.dumps(expected),"qa-encrypted-archive", "7.4.0",
                     tables["school_settings"][0].get("school_name","QA School"),QA_SCHOOL_CODE))
                report=cur.fetchone()[0]
                require(report["status"]=="completed" and report["tables"]==54 and
                        report["rows"]==sum(expected.values()) and
                        report["cutover_authorized"] is False, "QA atomic replay result invalid")
                for name in RESTORE_TABLES:
                    query = sql.SQL("""select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),'[]'::jsonb)
                                         from public.{} t""").format(sql.Identifier(name))
                    cur.execute(query)
                    got=cur.fetchone()[0]
                    before=tables[name]
                    if name=="profiles":
                        # The restore's normal trigger refreshes this one field.
                        for row in got:row.pop("updated_at",None)
                        before=[{k:v for k,v in row.items() if k!="updated_at"} for row in before]
                    normalized=lambda records: sorted(json.dumps(row,sort_keys=True,default=str) for row in records)
                    require(normalized(got)==normalized(before),
                            "QA restored row mismatch: "+name)
                cur.execute("""select status,package_checksum,package_size
                    from public.school_restore_jobs where id=%s::uuid""",(job,))
                persisted=cur.fetchone()
                require(persisted == ("completed",evidence["source_archive_sha256"],
                                     evidence["source_archive_bytes"]),
                        "Durable restore-job archive checksum/byte count mismatch")
        # With-block commits the entire import; exceptions roll back identity bootstrap and 54-table replay.

    return {"status":"ISOLATED_QA_ARCHIVE_TO_NEON_ATOMIC_IMPORT_VERIFIED",
            "database":TARGET_DB,"operational_tables":54,
            "archived_privacy_and_security_tables":10,
            "verified_rows":sum(expected.values()),"cutover_authorized":False,
            "candidate_sha256":evidence["qa_database_sha256"],
            "source_archive_sha256":evidence["source_archive_sha256"],
            "source_archive_bytes":evidence["source_archive_bytes"],
            "durable_job_archive_sha256":persisted[1],
            "durable_job_archive_bytes":persisted[2],
            "durable_archive_provenance_verified":True}


def main() -> None:
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate-root",required=True,type=Path)
    parser.add_argument("--synthetic-tenant-bootstrap",required=True,type=Path)
    args=parser.parse_args()
    url=os.getenv("QA_RECOVERY_DATABASE_URL","")
    evidence=execute(args.candidate_root,args.synthetic_tenant_bootstrap,url)
    print(json.dumps(evidence,sort_keys=True))


if __name__=="__main__":
    main()
